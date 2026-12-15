import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { advisorySeverity } from "../matcher/severity.js";
import type { AdvisoryStore } from "./advisory-store.js";
import { OsvRecordSchema, type OsvRecord } from "./osv-client.js";

const toDate = (value: string | undefined) => (value === undefined ? null : new Date(value));

/** The searchable copies of a record's fields (guide §10); `record` keeps the whole of it. */
function columns(record: OsvRecord) {
  const { level, cvssVector } = advisorySeverity(record);
  return {
    severity: level,
    cvssVector,
    aliases: record.aliases ?? [],
    summary: record.summary ?? null,
    details: record.details ?? null,
    references: (record.references as Prisma.InputJsonValue | undefined) ?? Prisma.DbNull,
    publishedAt: toDate(record.published),
    modifiedAt: new Date(record.modified),
    fetchedAt: new Date(),
    record: record as Prisma.InputJsonValue,
  };
}

export function createPrismaAdvisoryStore(prisma: PrismaClient): AdvisoryStore {
  return {
    async findMany(osvIds) {
      if (osvIds.length === 0) return [];
      const rows = await prisma.vulnerability.findMany({
        where: { osvId: { in: osvIds } },
        select: { osvId: true, modifiedAt: true, record: true },
      });
      return rows.flatMap((row) => {
        // Rows were checked when they were saved; one that no longer fits is fetched again instead.
        const record = OsvRecordSchema.safeParse(row.record);
        if (!record.success || !row.modifiedAt) return [];
        return [{ osvId: row.osvId, modifiedAt: row.modifiedAt, record: record.data }];
      });
    },

    async save(record) {
      const data = columns(record);
      await prisma.vulnerability.upsert({ where: { osvId: record.id }, create: { osvId: record.id, ...data }, update: data });
    },
  };
}
