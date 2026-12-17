import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import type { ProjectStore, ProjectSummary, ScanSummary } from "./project-store.js";

const summaryFields = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  scans: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
} as const;

const scanFields = {
  id: true,
  status: true,
  sourceFileName: true,
  createdAt: true,
  completedAt: true,
  _count: { select: { findings: true } },
} as const;

const toScan = ({ _count, ...scan }: { _count: { findings: number } } & Omit<ScanSummary, "findingCount">): ScanSummary => ({
  ...scan,
  findingCount: _count.findings,
});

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
          scans: { select: scanFields, orderBy: { createdAt: "desc" } },
        },
      });
      if (!row) return null;
      return { ...toSummary(row), scans: row.scans.map(toScan) };
    },

    async update(id, userId, changes) {
      const { count } = await prisma.project.updateMany({ where: { id, userId }, data: changes });
      return count ? summary(id, userId) : null;
    },

    async delete(id, userId) {
      const { count } = await prisma.project.deleteMany({ where: { id, userId } });
      return count > 0;
    },

    async addScan(projectId, userId, { sourceFileName, dependencies, skipped = [], warnings = [] }) {
      // One transaction, so the project can't be deleted between the check and the insert,
      // and a scan is never saved with only some of its packages.
      return prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({ where: { id: projectId, userId }, select: { id: true } });
        if (!project) return null;
        const scan = await tx.scan.create({
          data: {
            projectId,
            sourceFileName,
            skippedEntries: skipped as unknown as Prisma.InputJsonValue,
            manifestWarnings: warnings as unknown as Prisma.InputJsonValue,
          },
          select: scanFields,
        });
        await tx.dependency.createMany({
          data: dependencies.map((d) => ({
            scanId: scan.id,
            packageName: d.name,
            version: d.version,
            isDirect: d.isDirect,
            isDev: d.isDev,
            lockfilePath: d.path,
            requiredBy: d.requiredBy,
          })),
        });
        return toScan(scan);
      });
    },
  };
}
