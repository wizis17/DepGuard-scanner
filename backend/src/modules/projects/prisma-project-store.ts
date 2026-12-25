import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import type { ProjectStore, ProjectSummary, ScanSource, ScanSummary } from "./project-store.js";

/**
 * For the transactions that save a scan with all its packages. Prisma gives up after 5 s by
 * default, which 10,000 packages reached on a busy machine; the upload then failed.
 */
export const SAVE_SCAN_TRANSACTION = { timeout: 30_000 };

const summaryFields = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  scans: { select: { createdAt: true, sourceFileName: true, sourceRepo: true, sourceRef: true }, orderBy: { createdAt: "desc" }, take: 1 },
} as const;

const scanFields = {
  id: true,
  status: true,
  sourceFileName: true,
  createdAt: true,
  completedAt: true,
  sourceRepo: true,
  sourceRef: true,
  sourceCommit: true,
  _count: { select: { findings: true } },
} as const;

type SourceColumns = { sourceRepo: string | null; sourceRef: string | null; sourceCommit: string | null };

/** The three source columns as one value: all set for a GitHub import, else null (tracker 13.4). */
export const toSource = ({ sourceRepo, sourceRef, sourceCommit }: SourceColumns): ScanSource | null =>
  sourceRepo !== null && sourceRef !== null && sourceCommit !== null ? { repo: sourceRepo, ref: sourceRef, commit: sourceCommit } : null;

/** A ScanSource as its three columns (all null for an upload). */
export const sourceColumns = (source: ScanSource | null | undefined): SourceColumns => ({
  sourceRepo: source?.repo ?? null,
  sourceRef: source?.ref ?? null,
  sourceCommit: source?.commit ?? null,
});

const toScan = ({
  _count,
  sourceRepo,
  sourceRef,
  sourceCommit,
  ...scan
}: { _count: { findings: number } } & SourceColumns & Omit<ScanSummary, "findingCount" | "source">): ScanSummary => ({
  ...scan,
  findingCount: _count.findings,
  source: toSource({ sourceRepo, sourceRef, sourceCommit }),
});

type NewestScan = { createdAt: Date; sourceFileName: string; sourceRepo: string | null; sourceRef: string | null };
type SummaryRow = Omit<ProjectSummary, "lastScanAt" | "linkedRepo"> & { scans: NewestScan[] };

function toSummary({ scans, ...project }: SummaryRow): ProjectSummary {
  const newest = scans[0];
  const linkedRepo = newest?.sourceRepo && newest.sourceRef ? { repo: newest.sourceRepo, ref: newest.sourceRef, path: newest.sourceFileName } : null;
  return { ...project, lastScanAt: newest?.createdAt ?? null, linkedRepo };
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

    async addScan(projectId, userId, { sourceFileName, dependencies, skipped = [], warnings = [], source }) {
      // One transaction, so the project can't be deleted between the check and the insert,
      // and a scan is never saved with only some of its packages.
      return prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({ where: { id: projectId, userId }, select: { id: true } });
        if (!project) return null;
        const scan = await tx.scan.create({
          data: {
            projectId,
            sourceFileName,
            ...sourceColumns(source),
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
      }, SAVE_SCAN_TRANSACTION);
    },
  };
}
