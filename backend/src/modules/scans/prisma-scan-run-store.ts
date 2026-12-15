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

    async finish(scanId, { status, unchecked, findings }) {
      // Findings point at the kept advisory rows (saved by the advisory cache). Looked up first, so a
      // missing one stops the finish before anything is written and the run can fail the scan.
      const osvIds = [...new Set(findings.map((f) => f.osvId))];
      const kept = await prisma.vulnerability.findMany({ where: { osvId: { in: osvIds } }, select: { id: true, osvId: true } });
      const rowId = new Map(kept.map((v) => [v.osvId, v.id]));
      const missing = osvIds.find((osvId) => !rowId.has(osvId));
      if (missing) throw new Error(`Advisory ${missing} isn't kept in the database`);

      // OSV problems give a handful of distinct reasons, so one UPDATE per reason, not per package.
      const byReason = new Map<string, string[]>();
      for (const { dependencyId, reason } of unchecked) byReason.set(reason, [...(byReason.get(reason) ?? []), dependencyId]);

      await prisma.$transaction([
        ...[...byReason].map(([reason, ids]) =>
          prisma.dependency.updateMany({ where: { scanId, id: { in: ids } }, data: { uncheckedReason: reason } }),
        ),
        prisma.scanFinding.createMany({
          data: findings.map(({ dependencyId, osvId, affectedRange, fixedVersion }) => ({
            scanId,
            dependencyId,
            vulnerabilityId: rowId.get(osvId)!,
            affectedRange,
            fixedVersion,
          })),
          skipDuplicates: true, // a run repeated after a restart
        }),
        prisma.scan.updateMany({ where: { id: scanId }, data: { status, completedAt: new Date() } }),
      ]);
    },

    async fail(scanId, errorMessage) {
      await prisma.scan.updateMany({ where: { id: scanId }, data: { status: "FAILED", errorMessage, completedAt: new Date() } });
    },

    async requeueInterrupted() {
      // Only one server runs scans (guide §7), so at its start nothing can really be RUNNING.
      await prisma.scan.updateMany({ where: { status: "RUNNING" }, data: { status: "PENDING", startedAt: null } });
      const waiting = await prisma.scan.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, select: { id: true } });
      return waiting.map((scan) => scan.id);
    },
  };
}
