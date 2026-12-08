import type { PrismaClient } from "../../generated/prisma/client.js";
import type { OwnershipStore } from "./ownership-store.js";

/**
 * One query per check, with the owner inside the WHERE clause (finding → scan → project →
 * user). The resource is never loaded first and compared afterwards, so there is no path where
 * someone else's row reaches the code.
 */
export function createPrismaOwnershipStore(prisma: PrismaClient): OwnershipStore {
  return {
    async isOwner(resource, id, userId) {
      switch (resource) {
        case "project":
          return (await prisma.project.count({ where: { id, userId } })) > 0;
        case "scan":
          return (await prisma.scan.count({ where: { id, project: { userId } } })) > 0;
        case "finding":
          return (await prisma.scanFinding.count({ where: { id, scan: { project: { userId } } } })) > 0;
      }
    },
  };
}
