import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import { createPrismaScanStore } from "./prisma-scan-store.js";
import type { ScanStore } from "./scan-store.js";

const url = testDatabaseUrl();

// Tracker 12.1. Owner checks and counts are in the queries, so they are tested on PostgreSQL itself.
describe.skipIf(!url)("Prisma scan store: results (real database)", () => {
  let prisma: PrismaClient;
  let scans: ScanStore;
  let alice: string;
  let bob: string;
  let projectId: string;
  let scanId: string;
  const tag = randomUUID().slice(0, 8);
  const osvId = (n: string) => `TEST-${tag}-${n}`;

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    scans = createPrismaScanStore(prisma);
    const user = (name: string) => prisma.user.create({ data: { name, email: `${name}-${tag}@example.test`, passwordHash: "not-a-real-hash" } });
    alice = (await user("alice")).id;
    bob = (await user("bob")).id;
    projectId = (await prisma.project.create({ data: { userId: alice, name: "shop-api" } })).id;

    const scan = await prisma.scan.create({
      data: {
        projectId,
        sourceFileName: "package-lock.json",
        status: "PARTIAL",
        completedAt: new Date("2026-12-01T14:33:00Z"),
        skippedEntries: [{ path: "node_modules/is-number", reason: "not from the npm registry" }],
      },
    });
    scanId = scan.id;
    const dep = (packageName: string, version: string, isDirect: boolean, extra: object = {}) =>
      prisma.dependency.create({ data: { scanId, packageName, version, isDirect, lockfilePath: `node_modules/${packageName}`, ...extra } });
    const lodash = await dep("lodash", "4.17.20", true);
    const qs = await dep("qs", "6.7.0", false);
    await dep("ms", "2.0.0", false, { uncheckedReason: "OSV answered HTTP 503" });
    await dep("@types/ms", "0.7.34", true, { isDev: true });

    const advisory = (n: string, severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "UNKNOWN") =>
      prisma.vulnerability.create({ data: { osvId: osvId(n), severity, summary: `Advisory ${n}`, record: { id: osvId(n) } } });
    const found = async (dependencyId: string, vulnerabilityId: string, fixedVersion: string | null) =>
      prisma.scanFinding.create({ data: { scanId, dependencyId, vulnerabilityId, affectedRange: fixedVersion ? `<${fixedVersion}` : null, fixedVersion } });
    await found(lodash.id, (await advisory("med", "MEDIUM")).id, "4.17.21");
    await found(qs.id, (await advisory("high-qs", "HIGH")).id, "6.7.3");
    await found(lodash.id, (await advisory("high-lodash", "HIGH")).id, "4.17.21");
    await found(qs.id, (await advisory("unknown", "UNKNOWN")).id, null);
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { id: { in: [alice, bob].filter(Boolean) } } });
    await prisma.vulnerability.deleteMany({ where: { osvId: { startsWith: `TEST-${tag}` } } });
    await prisma.$disconnect();
  });

  it("gives the scan with its project, package counts and findings per severity", async () => {
    expect(await scans.getScan(scanId, alice)).toEqual({
      id: scanId,
      projectId,
      projectName: "shop-api",
      status: "PARTIAL",
      sourceFileName: "package-lock.json",
      createdAt: expect.any(Date),
      completedAt: new Date("2026-12-01T14:33:00Z"),
      errorMessage: null,
      packages: { total: 4, direct: 2, unchecked: 1, skipped: 1 },
      severityCounts: { CRITICAL: 0, HIGH: 2, MEDIUM: 1, LOW: 0, UNKNOWN: 1 },
      findingCount: 4,
    });
  });

  it("lists findings most severe first, direct before transitive, with package and advisory details", async () => {
    const findings = await scans.listFindings(scanId, alice);

    expect(findings?.map((f) => `${f.severity} ${f.packageName} ${f.osvId}`)).toEqual([
      `HIGH lodash ${osvId("high-lodash")}`,
      `HIGH qs ${osvId("high-qs")}`,
      `MEDIUM lodash ${osvId("med")}`,
      `UNKNOWN qs ${osvId("unknown")}`,
    ]);
    expect(findings?.[1]).toEqual({
      id: expect.any(String),
      severity: "HIGH",
      packageName: "qs",
      version: "6.7.0",
      isDirect: false,
      isDev: false,
      path: "node_modules/qs",
      osvId: osvId("high-qs"),
      summary: "Advisory high-qs",
      affectedRange: "<6.7.3",
      fixedVersion: "6.7.3",
    });
    expect(findings?.[3]).toMatchObject({ fixedVersion: null, affectedRange: null });
  });

  it("filters by severity", async () => {
    const findings = await scans.listFindings(scanId, alice, ["UNKNOWN", "MEDIUM"]);
    expect(findings?.map((f) => f.severity)).toEqual(["MEDIUM", "UNKNOWN"]);
  });

  it("gives nothing for another user's scan or an unknown one", async () => {
    expect(await scans.getScan(scanId, bob)).toBeNull();
    expect(await scans.listFindings(scanId, bob)).toBeNull();
    expect(await scans.getScan(randomUUID(), alice)).toBeNull();
    expect(await scans.listFindings(randomUUID(), alice)).toBeNull();
  });
});
