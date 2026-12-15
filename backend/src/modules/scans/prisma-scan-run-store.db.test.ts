import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createPrismaProjectStore } from "../projects/prisma-project-store.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import { createPrismaScanRunStore } from "./prisma-scan-run-store.js";
import type { ScanRunStore } from "./scan-run-store.js";

const url = testDatabaseUrl();

describe.skipIf(!url)("Prisma scan run store (real database)", () => {
  let prisma: PrismaClient;
  let runs: ScanRunStore;
  let userId: string;
  let projectId: string;
  const advisory = `TEST-${randomUUID().slice(0, 8)}`;
  const advisoryIds = [`${advisory}-1`, `${advisory}-2`];

  /** A new PENDING scan with lodash and ms, and one skipped lockfile entry. */
  async function newScan() {
    const scan = await createPrismaProjectStore(prisma).addScan(projectId, userId, {
      sourceFileName: "package-lock.json",
      dependencies: [
        { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash" },
        { name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/ms" },
      ],
      skipped: [{ path: "node_modules/is-number", reason: "not from the npm registry" }],
      warnings: [],
    });
    return scan!.id;
  }

  const dependencyIds = async (scanId: string) =>
    Object.fromEntries((await prisma.dependency.findMany({ where: { scanId } })).map((d) => [d.packageName, d.id]));

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    runs = createPrismaScanRunStore(prisma);
    const tag = randomUUID().slice(0, 8);
    userId = (await prisma.user.create({ data: { name: "runner", email: `runner-${tag}@example.test`, passwordHash: "not-a-real-hash" } })).id;
    projectId = (await createPrismaProjectStore(prisma).create(userId, { name: "shop-api", description: null })).id;
    // Findings point at advisories, which the advisory cache saves before a scan finishes.
    for (const osvId of advisoryIds) {
      await prisma.vulnerability.create({ data: { osvId, modifiedAt: new Date(), record: { id: osvId, modified: "2026-01-01T00:00:00Z" } } });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    if (userId) await prisma.user.delete({ where: { id: userId } }); // its scans and their findings go with it
    await prisma.vulnerability.deleteMany({ where: { osvId: { startsWith: advisory } } });
    await prisma.$disconnect();
  });

  it("starts a waiting scan: RUNNING with a start time, and hands over its packages and skipped count", async () => {
    const scanId = await newScan();
    const ids = await dependencyIds(scanId);

    const toRun = await runs.start(scanId);

    expect(toRun?.skippedCount).toBe(1);
    expect(toRun?.dependencies.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { id: ids.lodash, name: "lodash", version: "4.17.20" },
      { id: ids.ms, name: "ms", version: "2.0.0" },
    ]);
    const row = await prisma.scan.findUniqueOrThrow({ where: { id: scanId } });
    expect(row.status).toBe("RUNNING");
    expect(row.startedAt).toBeInstanceOf(Date);
  });

  it("starts a scan only once, even when two runs ask at the same time", async () => {
    const scanId = await newScan();

    const [first, second] = await Promise.all([runs.start(scanId), runs.start(scanId)]);

    expect([first, second].filter((r) => r !== null)).toHaveLength(1);
    expect(await runs.start(scanId)).toBeNull();
  });

  it("doesn't start an unknown scan", async () => {
    expect(await runs.start(randomUUID())).toBeNull();
  });

  it("finishes a scan as PARTIAL and records why each unchecked package wasn't checked", async () => {
    const scanId = await newScan();
    const ids = await dependencyIds(scanId);
    await runs.start(scanId);

    await runs.finish(scanId, { status: "PARTIAL", unchecked: [{ dependencyId: ids.ms!, reason: "OSV answered HTTP 503" }], findings: [] });

    const row = await prisma.scan.findUniqueOrThrow({ where: { id: scanId }, include: { dependencies: true } });
    expect(row.status).toBe("PARTIAL");
    expect(row.completedAt).toBeInstanceOf(Date);
    expect(Object.fromEntries(row.dependencies.map((d) => [d.packageName, d.uncheckedReason]))).toEqual({
      lodash: null,
      ms: "OSV answered HTTP 503",
    });
  });

  it("only touches the packages of the scan it finishes", async () => {
    const scanId = await newScan();
    const other = await newScan();
    const otherIds = await dependencyIds(other);
    await runs.start(scanId);

    await runs.finish(scanId, { status: "PARTIAL", unchecked: [{ dependencyId: otherIds.lodash!, reason: "should not be saved" }], findings: [] });

    const otherRows = await prisma.dependency.findMany({ where: { scanId: other } });
    expect(otherRows.every((d) => d.uncheckedReason === null)).toBe(true);
  });

  it("finishes a scan as COMPLETED", async () => {
    const scanId = await newScan();
    await runs.start(scanId);

    await runs.finish(scanId, { status: "COMPLETED", unchecked: [], findings: [] });

    const row = await prisma.scan.findUniqueOrThrow({ where: { id: scanId } });
    expect(row).toMatchObject({ status: "COMPLETED", errorMessage: null });
    expect(row.completedAt).toBeInstanceOf(Date);
  });

  it("fails a scan with a message", async () => {
    const scanId = await newScan();
    await runs.start(scanId);

    await runs.fail(scanId, "The scan stopped because of an unexpected error. Try again.");

    const row = await prisma.scan.findUniqueOrThrow({ where: { id: scanId } });
    expect(row).toMatchObject({ status: "FAILED", errorMessage: "The scan stopped because of an unexpected error. Try again." });
    expect(row.completedAt).toBeInstanceOf(Date);
  });

  it("saves the findings with the scan, linked to the package and the kept advisory", async () => {
    const scanId = await newScan();
    const ids = await dependencyIds(scanId);
    await runs.start(scanId);

    await runs.finish(scanId, {
      status: "COMPLETED",
      unchecked: [],
      findings: [
        { dependencyId: ids.lodash!, osvId: advisoryIds[0]!, affectedRange: "<4.17.21", fixedVersion: "4.17.21" },
        { dependencyId: ids.lodash!, osvId: advisoryIds[1]!, affectedRange: null, fixedVersion: null },
      ],
    });

    const rows = await prisma.scanFinding.findMany({ where: { scanId }, include: { vulnerability: true }, orderBy: { affectedRange: "asc" } });
    expect(rows.map((r) => ({ ...r, osvId: r.vulnerability.osvId }))).toEqual([
      expect.objectContaining({ dependencyId: ids.lodash, osvId: advisoryIds[0], affectedRange: "<4.17.21", fixedVersion: "4.17.21", status: "OPEN" }),
      expect.objectContaining({ dependencyId: ids.lodash, osvId: advisoryIds[1], affectedRange: null, fixedVersion: null, status: "OPEN" }),
    ]);
  });

  it("saves nothing when a finding names an advisory that isn't kept, so the scan can be failed cleanly", async () => {
    const scanId = await newScan();
    const ids = await dependencyIds(scanId);
    await runs.start(scanId);

    await expect(
      runs.finish(scanId, {
        status: "PARTIAL",
        unchecked: [{ dependencyId: ids.ms!, reason: "OSV answered HTTP 503" }],
        findings: [{ dependencyId: ids.lodash!, osvId: `${advisory}-missing`, affectedRange: null, fixedVersion: null }],
      }),
    ).rejects.toThrow(/missing/);

    const row = await prisma.scan.findUniqueOrThrow({ where: { id: scanId }, include: { dependencies: true } });
    expect(row.status).toBe("RUNNING");
    expect(row.dependencies.every((d) => d.uncheckedReason === null)).toBe(true);
    expect(await prisma.scanFinding.count({ where: { scanId } })).toBe(0);
  });

  it("puts scans a stopped server left running back in the queue, and lists every waiting scan, oldest first", async () => {
    const interrupted = await newScan();
    await runs.start(interrupted);
    const waiting = await newScan();

    const queue = await runs.requeueInterrupted();

    const mine = queue.filter((id) => id === interrupted || id === waiting);
    expect(mine).toEqual([interrupted, waiting]);
    const row = await prisma.scan.findUniqueOrThrow({ where: { id: interrupted } });
    expect(row).toMatchObject({ status: "PENDING", startedAt: null });
  });
});
