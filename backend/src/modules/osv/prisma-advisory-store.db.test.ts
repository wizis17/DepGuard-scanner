import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import type { AdvisoryStore } from "./advisory-store.js";
import type { OsvRecord } from "./osv-client.js";
import { createPrismaAdvisoryStore } from "./prisma-advisory-store.js";

const url = testDatabaseUrl();

/** The real lodash record (fetched 2026-12-15), under a test-only id so runs never collide. */
const lodash = JSON.parse(
  readFileSync(new URL("../../../../test-fixtures/osv-records/GHSA-35jh-r3h4-6jhm.json", import.meta.url), "utf8"),
) as OsvRecord;

describe.skipIf(!url)("Prisma advisory store (real database)", () => {
  let prisma: PrismaClient;
  let store: AdvisoryStore;
  const prefix = `TEST-${randomUUID().slice(0, 8)}`;
  const id = (name: string) => `${prefix}-${name}`;

  beforeAll(() => {
    prisma = connectTestDb(url!);
    store = createPrismaAdvisoryStore(prisma);
  });

  afterAll(async () => {
    await prisma.vulnerability.deleteMany({ where: { osvId: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("keeps the whole record and gives it back unchanged", async () => {
    const record = { ...lodash, id: id("whole") };
    await store.save(record);

    const [found] = await store.findMany([record.id]);
    expect(found?.record).toEqual(record);
    expect(found?.osvId).toBe(record.id);
    // PostgreSQL keeps milliseconds; OSV's nanoseconds are cut off.
    expect(found?.modifiedAt.toISOString()).toBe("2026-10-17T02:55:38.085Z");
  });

  it("fills the columns that other features search and show", async () => {
    const record = { ...lodash, id: id("columns") };
    await store.save(record);

    const row = await prisma.vulnerability.findUniqueOrThrow({ where: { osvId: record.id } });
    expect(row).toMatchObject({
      aliases: ["CVE-2021-23337"],
      summary: "Command Injection in lodash",
      details: lodash.details,
      references: lodash.references,
      publishedAt: new Date("2021-05-06T16:05:51Z"),
      // Tracker 10.2: GitHub's label and the CVSS vector as published (D34).
      severity: "HIGH",
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H",
    });
  });

  it("keeps the severity up to date when a newer version of the advisory changes it", async () => {
    const first = { ...lodash, id: id("regraded") };
    await store.save(first);
    await store.save({ ...first, modified: "2026-12-01T00:00:00Z", database_specific: { severity: "CRITICAL" }, severity: [] });

    const row = await prisma.vulnerability.findUniqueOrThrow({ where: { osvId: first.id } });
    expect(row).toMatchObject({ severity: "CRITICAL", cvssVector: null });
  });

  it("replaces the kept copy when a newer version is saved, instead of adding a second row", async () => {
    const first = { ...lodash, id: id("update") };
    await store.save(first);
    const before = await prisma.vulnerability.findUniqueOrThrow({ where: { osvId: first.id } });

    const newer = { ...first, modified: "2026-12-01T00:00:00Z", summary: "Changed summary" };
    await store.save(newer);

    const rows = await prisma.vulnerability.findMany({ where: { osvId: first.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ summary: "Changed summary", modifiedAt: new Date("2026-12-01T00:00:00Z") });
    expect(rows[0]!.fetchedAt.getTime()).toBeGreaterThanOrEqual(before.fetchedAt.getTime());
    expect((await store.findMany([first.id]))[0]?.record).toEqual(newer);
  });

  it("finds only the ids asked for that it has", async () => {
    await store.save({ ...lodash, id: id("a") });
    await store.save({ ...lodash, id: id("b") });

    const found = await store.findMany([id("a"), id("missing")]);
    expect(found.map((a) => a.osvId)).toEqual([id("a")]);
  });

  it("leaves out a kept row whose record doesn't read as an OSV record, so it gets fetched again", async () => {
    // E.g. a row written by hand or by an older version of DepGuard.
    await prisma.vulnerability.create({ data: { osvId: id("broken"), modifiedAt: new Date(), record: { id: id("broken") } } });
    expect(await store.findMany([id("broken")])).toEqual([]);
  });

  it("keeps a record without the optional fields", async () => {
    const bare: OsvRecord = { id: id("bare"), modified: "2026-01-01T00:00:00Z" };
    await store.save(bare);

    const row = await prisma.vulnerability.findUniqueOrThrow({ where: { osvId: bare.id } });
    expect(row).toMatchObject({
      aliases: [],
      summary: null,
      details: null,
      references: null,
      publishedAt: null,
      severity: "UNKNOWN",
      cvssVector: null,
    });
    expect((await store.findMany([bare.id]))[0]?.record).toEqual(bare);
  });
});
