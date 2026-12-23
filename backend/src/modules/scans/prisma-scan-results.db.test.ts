import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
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
      source: null,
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
      // These packages were saved without who requires them, like scans from before 12.2.
      via: null,
    });
    expect(findings?.[3]).toMatchObject({ fixedVersion: null, affectedRange: null });
  });

  it("filters by severity", async () => {
    const findings = await scans.listFindings(scanId, alice, ["UNKNOWN", "MEDIUM"]);
    expect(findings?.map((f) => f.severity)).toEqual(["MEDIUM", "UNKNOWN"]);
  });

  it("gives one finding with the advisory's details, the severity source from its record, and the paths in (tracker 12.2)", async () => {
    const lodash = JSON.parse(readFileSync(new URL("../../../../test-fixtures/osv-records/GHSA-35jh-r3h4-6jhm.json", import.meta.url), "utf8"));
    const scan = await prisma.scan.create({ data: { projectId, sourceFileName: "package-lock.json", status: "COMPLETED" } });
    const dep = (packageName: string, version: string, path: string, requiredBy: string[], isDirect = false) =>
      prisma.dependency.create({ data: { scanId: scan.id, packageName, version, isDirect, lockfilePath: path, requiredBy } });
    await dep("express", "4.17.1", "node_modules/express", [""], true);
    await dep("body-parser", "1.19.0", "node_modules/body-parser", ["node_modules/express"]);
    const target = await dep("lodash", "4.17.20", "node_modules/lodash", ["node_modules/body-parser", "node_modules/express"]);
    const vulnerability = await prisma.vulnerability.create({
      data: {
        osvId: osvId("record"),
        severity: "HIGH",
        summary: "Command Injection in lodash",
        aliases: ["CVE-2021-23337"],
        cvssVector: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H",
        references: [
          { type: "ADVISORY", url: "https://nvd.nist.gov/vuln/detail/CVE-2021-23337" },
          { type: "WEB", url: "javascript:alert(document.cookie)" },
        ],
        record: { ...lodash, id: osvId("record") },
      },
    });
    const finding = await prisma.scanFinding.create({
      data: { scanId: scan.id, dependencyId: target.id, vulnerabilityId: vulnerability.id, affectedRange: "<4.17.21", fixedVersion: "4.17.21" },
    });

    expect(await scans.getFinding(finding.id, alice)).toEqual({
      id: finding.id,
      scanId: scan.id,
      severity: "HIGH",
      packageName: "lodash",
      version: "4.17.20",
      isDirect: false,
      isDev: false,
      path: "node_modules/lodash",
      osvId: osvId("record"),
      summary: "Command Injection in lodash",
      affectedRange: "<4.17.21",
      fixedVersion: "4.17.21",
      via: ["express", "lodash"],
      aliases: ["CVE-2021-23337"],
      // GitHub's label is in the real record; its CVSS 3.1 vector scores 7.2.
      severitySource: "github",
      cvssScore: 7.2,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H",
      advisoryUrl: `https://osv.dev/vulnerability/${osvId("record")}`,
      references: [{ type: "ADVISORY", url: "https://nvd.nist.gov/vuln/detail/CVE-2021-23337" }],
      paths: [
        [{ kind: "project" }, { kind: "package", name: "express", version: "4.17.1" }, { kind: "package", name: "lodash", version: "4.17.20" }],
        [
          { kind: "project" },
          { kind: "package", name: "express", version: "4.17.1" },
          { kind: "package", name: "body-parser", version: "1.19.0" },
          { kind: "package", name: "lodash", version: "4.17.20" },
        ],
      ],
      morePaths: false,
      pathsRecorded: true,
      // Transitive: express brings it in (the first step of the shortest path), so the advice is an override.
      remediation: {
        kind: "override",
        packageName: "lodash",
        fixedVersion: "4.17.21",
        parent: "express",
        override: '"overrides": { "express": { "lodash": "4.17.21" } }',
        command: "npm install",
      },
    });
    expect(await scans.getFinding(finding.id, bob)).toBeNull();
    expect(await scans.getFinding(randomUUID(), alice)).toBeNull();
  });

  it("reads the severity source from the record: none when the advisory gives no severity (MAL-2025-20690)", async () => {
    const malware = JSON.parse(readFileSync(new URL("../../../../test-fixtures/osv-records/MAL-2025-20690.json", import.meta.url), "utf8"));
    const scan = await prisma.scan.create({ data: { projectId, sourceFileName: "package-lock.json", status: "COMPLETED" } });
    const target = await prisma.dependency.create({
      data: { scanId: scan.id, packageName: "flatmap-stream", version: "0.1.1", isDirect: true, lockfilePath: "node_modules/flatmap-stream", requiredBy: [""] },
    });
    const vulnerability = await prisma.vulnerability.create({ data: { osvId: osvId("malware"), record: { ...malware, id: osvId("malware") } } });
    const finding = await prisma.scanFinding.create({ data: { scanId: scan.id, dependencyId: target.id, vulnerabilityId: vulnerability.id } });

    expect(await scans.getFinding(finding.id, alice)).toMatchObject({ severity: "UNKNOWN", severitySource: "none", cvssScore: null, cvssVector: null });
  });

  it("says paths weren't recorded for a scan saved before 12.2", async () => {
    const old = await prisma.scanFinding.findFirstOrThrow({ where: { scanId, vulnerability: { osvId: osvId("high-qs") } } });

    expect(await scans.getFinding(old.id, alice)).toMatchObject({ via: null, paths: [], morePaths: false, pathsRecorded: false });
  });

  it("still suggests a fix for a scan saved before 12.2: the override with no parent, and the upgrade without -w (tracker 13.1)", async () => {
    const qs = await prisma.scanFinding.findFirstOrThrow({ where: { scanId, vulnerability: { osvId: osvId("high-qs") } } });
    const lodash = await prisma.scanFinding.findFirstOrThrow({ where: { scanId, vulnerability: { osvId: osvId("high-lodash") } } });
    const none = await prisma.scanFinding.findFirstOrThrow({ where: { scanId, vulnerability: { osvId: osvId("unknown") } } });

    expect((await scans.getFinding(qs.id, alice))?.remediation).toEqual({
      kind: "override",
      packageName: "qs",
      fixedVersion: "6.7.3",
      parent: null,
      override: '"overrides": { "qs": "6.7.3" }',
      command: "npm install",
    });
    expect((await scans.getFinding(lodash.id, alice))?.remediation).toEqual({ kind: "upgrade", packageName: "lodash", fixedVersion: "4.17.21", command: "npm install lodash@4.17.21" });
    expect((await scans.getFinding(none.id, alice))?.remediation).toEqual({ kind: "none" });
  });

  it("gives the report data: the scan, its findings in table order with the suggested fix, and the unchecked packages (tracker 13.2)", async () => {
    const report = await scans.getReport(scanId, alice);

    expect(report?.scan).toMatchObject({ id: scanId, status: "PARTIAL", findingCount: 4 });
    expect(report?.findings.map((f) => f.id)).toEqual((await scans.listFindings(scanId, alice))!.map((f) => f.id));
    // No paths recorded on this scan (made the pre-12.2 way): the override names no parent.
    const qs = report?.findings.find((f) => f.osvId === osvId("high-qs"));
    expect(qs).toMatchObject({ aliases: [], remediation: { kind: "override", parent: null, override: '"overrides": { "qs": "6.7.3" }' } });
    expect(report?.unchecked).toEqual([{ name: "ms", version: "2.0.0", reason: "OSV answered HTTP 503" }]);

    expect(await scans.getReport(scanId, bob)).toBeNull();
    expect(await scans.getReport(randomUUID(), alice)).toBeNull();
  });

  it("gives nothing for another user's scan or an unknown one", async () => {
    expect(await scans.getScan(scanId, bob)).toBeNull();
    expect(await scans.listFindings(scanId, bob)).toBeNull();
    expect(await scans.getScan(randomUUID(), alice)).toBeNull();
    expect(await scans.listFindings(randomUUID(), alice)).toBeNull();
  });
});
