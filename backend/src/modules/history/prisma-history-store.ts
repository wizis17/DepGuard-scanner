import type { PrismaClient } from "../../generated/prisma/client.js";
import type { SnapshotFinding } from "./compare-scans.js";
import type { ComparedScan, HistoryStore } from "./history-store.js";
import { buildHistory } from "./scan-history.js";

const findingFields = {
  select: {
    dependency: { select: { packageName: true, version: true } },
    vulnerability: { select: { osvId: true, severity: true, summary: true } },
  },
} as const;

type FindingRow = {
  dependency: { packageName: string; version: string };
  vulnerability: { osvId: string; severity: SnapshotFinding["severity"]; summary: string | null };
};

const toFinding = ({ dependency, vulnerability }: FindingRow): SnapshotFinding => ({
  packageName: dependency.packageName,
  version: dependency.version,
  osvId: vulnerability.osvId,
  severity: vulnerability.severity,
  summary: vulnerability.summary,
});

/** Every query has the owner in its WHERE clause (scan → project → user). */
export function createPrismaHistoryStore(prisma: PrismaClient): HistoryStore {
  return {
    async history(projectId, userId) {
      const project = await prisma.project.findFirst({
        where: { id: projectId, userId },
        select: {
          scans: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              status: true,
              sourceFileName: true,
              createdAt: true,
              completedAt: true,
              _count: { select: { dependencies: true } },
              // The table only needs which packages weren't checked, not the whole inventory.
              dependencies: { where: { uncheckedReason: { not: null } }, select: { packageName: true, version: true } },
              findings: findingFields,
            },
          },
        },
      });
      if (!project) return null;
      return buildHistory(
        project.scans.map(({ _count, dependencies, findings, ...scan }) => ({
          ...scan,
          packageCount: _count.dependencies,
          snapshot: {
            packages: dependencies.map((d) => ({ name: d.packageName, version: d.version, unchecked: true })),
            findings: findings.map(toFinding),
          },
        })),
      );
    },

    async pair(scanId, withScanId, userId) {
      const scans = await prisma.scan.findMany({
        where: { id: { in: [scanId, withScanId] }, project: { userId } },
        select: {
          id: true,
          projectId: true,
          status: true,
          sourceFileName: true,
          createdAt: true,
          dependencies: { select: { packageName: true, version: true, uncheckedReason: true } },
          findings: findingFields,
        },
      });
      const current = scans.find((s) => s.id === scanId);
      const base = scans.find((s) => s.id === withScanId);
      if (!current || !base || current.projectId !== base.projectId) return null;

      const toCompared = ({ id, status, sourceFileName, createdAt, dependencies, findings }: typeof current): ComparedScan => ({
        id,
        status,
        sourceFileName,
        createdAt,
        snapshot: {
          packages: dependencies.map((d) => ({ name: d.packageName, version: d.version, unchecked: d.uncheckedReason !== null })),
          findings: findings.map(toFinding),
        },
      });
      return { current: toCompared(current), base: toCompared(base) };
    },
  };
}
