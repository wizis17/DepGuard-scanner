import type { PrismaClient } from "../../generated/prisma/client.js";
import type { ScanRunStore } from "./scan-run-store.js";

/**
 * Every write is an updateMany on the scan id, so a scan whose project was deleted while it ran
 * (the rows are gone by cascade) is quietly skipped instead of crashing the run.
 */
export function createPrismaScanRunStore(prisma: PrismaClient): ScanRunStore {
  return {
    async start(scanId) {
      // One UPDATE that only matches a PENDING scan: if two runs ask at once, only one gets it.
      const started = await prisma.scan.updateMany({
        where: { id: scanId, status: "PENDING" },
        data: { status: "RUNNING", startedAt: new Date() },
      });
      if (started.count === 0) return null;

      const scan = await prisma.scan.findUnique({
        where: { id: scanId },
        select: { skippedEntries: true, dependencies: { select: { id: true, packageName: true, version: true } } },
      });
      if (!scan) return null; // deleted since
      return {
        dependencies: scan.dependencies.map((d) => ({ id: d.id, name: d.packageName, version: d.version })),
        skippedCount: Array.isArray(scan.skippedEntries) ? scan.skippedEntries.length : 0,
      };
    },

    async finish(scanId, { status, unchecked }) {
      // OSV problems give a handful of distinct reasons, so one UPDATE per reason, not per package.
      const byReason = new Map<string, string[]>();
      for (const { dependencyId, reason } of unchecked) byReason.set(reason, [...(byReason.get(reason) ?? []), dependencyId]);

      await prisma.$transaction([
        ...[...byReason].map(([reason, ids]) =>
          prisma.dependency.updateMany({ where: { scanId, id: { in: ids } }, data: { uncheckedReason: reason } }),
        ),
        prisma.scan.updateMany({ where: { id: scanId }, data: { status, completedAt: new Date() } }),
      ]);
    },

    async fail(scanId, errorMessage) {
      await prisma.scan.updateMany({ where: { id: scanId }, data: { status: "FAILED", errorMessage, completedAt: new Date() } });
    },
  };
}
