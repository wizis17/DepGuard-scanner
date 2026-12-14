import type { PrismaClient } from "../../generated/prisma/client.js";
import { compareDependencies, type ScanStore } from "./scan-store.js";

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
  };
}
