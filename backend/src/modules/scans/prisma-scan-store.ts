import type { PrismaClient } from "../../generated/prisma/client.js";
import { compareDependencies, compareFindings, noFindings, type ScanStore } from "./scan-store.js";

/** Every query has the owner in its WHERE clause (scan → project → user). */
export function createPrismaScanStore(prisma: PrismaClient): ScanStore {
  return {
    async listDependencies(scanId, userId) {
      const scan = await prisma.scan.findFirst({
        where: { id: scanId, project: { userId } },
        select: {
          dependencies: {
            select: { id: true, packageName: true, version: true, isDirect: true, isDev: true, lockfilePath: true, uncheckedReason: true },
          },
        },
      });
      if (!scan) return null;
      return scan.dependencies
        .map((d) => ({
          id: d.id,
          name: d.packageName,
          version: d.version,
          isDirect: d.isDirect,
          isDev: d.isDev,
          path: d.lockfilePath,
          uncheckedReason: d.uncheckedReason,
        }))
        .sort(compareDependencies);
    },

    async getScan(scanId, userId) {
      const scan = await prisma.scan.findFirst({
        where: { id: scanId, project: { userId } },
        select: {
          id: true,
          projectId: true,
          project: { select: { name: true } },
          status: true,
          sourceFileName: true,
          createdAt: true,
          completedAt: true,
          errorMessage: true,
          skippedEntries: true,
          _count: { select: { dependencies: true, findings: true } },
        },
      });
      if (!scan) return null;
      // Counted by the database: a scan can have thousands of packages.
      const [direct, unchecked, bySeverity] = await Promise.all([
        prisma.dependency.count({ where: { scanId, isDirect: true } }),
        prisma.dependency.count({ where: { scanId, uncheckedReason: { not: null } } }),
        prisma.scanFinding.findMany({ where: { scanId }, select: { vulnerability: { select: { severity: true } } } }),
      ]);
      const severityCounts = noFindings();
      for (const { vulnerability } of bySeverity) severityCounts[vulnerability.severity]++;
      return {
        id: scan.id,
        projectId: scan.projectId,
        projectName: scan.project.name,
        status: scan.status,
        sourceFileName: scan.sourceFileName,
        createdAt: scan.createdAt,
        completedAt: scan.completedAt,
        errorMessage: scan.errorMessage,
        packages: {
          total: scan._count.dependencies,
          direct,
          unchecked,
          skipped: Array.isArray(scan.skippedEntries) ? scan.skippedEntries.length : 0,
        },
        severityCounts,
        findingCount: scan._count.findings,
      };
    },

    async listFindings(scanId, userId, severities) {
      const scan = await prisma.scan.findFirst({
        where: { id: scanId, project: { userId } },
        select: {
          findings: {
            where: severities ? { vulnerability: { severity: { in: severities } } } : {},
            select: {
              id: true,
              affectedRange: true,
              fixedVersion: true,
              dependency: { select: { packageName: true, version: true, isDirect: true, isDev: true, lockfilePath: true } },
              vulnerability: { select: { osvId: true, severity: true, summary: true } },
            },
          },
        },
      });
      if (!scan) return null;
      return scan.findings
        .map(({ id, affectedRange, fixedVersion, dependency, vulnerability }) => ({
          id,
          severity: vulnerability.severity,
          packageName: dependency.packageName,
          version: dependency.version,
          isDirect: dependency.isDirect,
          isDev: dependency.isDev,
          path: dependency.lockfilePath,
          osvId: vulnerability.osvId,
          summary: vulnerability.summary,
          affectedRange,
          fixedVersion,
        }))
        .sort(compareFindings);
    },
  };
}
