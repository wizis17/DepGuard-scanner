import type { PrismaClient } from "../../generated/prisma/client.js";
import type { ProjectStore, ProjectSummary } from "./project-store.js";

const summaryFields = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  scans: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
} as const;

type SummaryRow = Omit<ProjectSummary, "lastScanAt"> & { scans: { createdAt: Date }[] };

function toSummary({ scans, ...project }: SummaryRow): ProjectSummary {
  return { ...project, lastScanAt: scans[0]?.createdAt ?? null };
}

/** Every query has `userId` in its WHERE clause, so it can only see the caller's own projects. */
export function createPrismaProjectStore(prisma: PrismaClient): ProjectStore {
  async function summary(id: string, userId: string) {
    const row = await prisma.project.findFirst({ where: { id, userId }, select: summaryFields });
    return row ? toSummary(row) : null;
  }

  return {
    async listForUser(userId) {
      const rows = await prisma.project.findMany({
        where: { userId },
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
        select: summaryFields,
      });
      return rows.map(toSummary);
    },

    async create(userId, project) {
      return toSummary(await prisma.project.create({ data: { ...project, userId }, select: summaryFields }));
    },

    async get(id, userId) {
      const row = await prisma.project.findFirst({
        where: { id, userId },
        select: {
          ...summaryFields,
          scans: {
            select: { id: true, status: true, sourceFileName: true, createdAt: true, completedAt: true },
            orderBy: { createdAt: "desc" },
          },
        },
      });
      if (!row) return null;
      return { ...toSummary(row), scans: row.scans };
    },

    async update(id, userId, changes) {
      const { count } = await prisma.project.updateMany({ where: { id, userId }, data: changes });
      return count ? summary(id, userId) : null;
    },

    async delete(id, userId) {
      const { count } = await prisma.project.deleteMany({ where: { id, userId } });
      return count > 0;
    },
  };
}
