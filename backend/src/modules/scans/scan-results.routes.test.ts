import { readFileSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
/** Real npm output: debug 2.6.9, lodash 4.17.20 and @types/ms 0.7.34 (dev) are direct; ms 2.0.0 is transitive. */
const NPM_BASIC = readFileSync(new URL("../../../../test-fixtures/npm-basic/package-lock.json", import.meta.url));

type Built = Awaited<ReturnType<typeof aliceAndBob>>;

const advisory = (packageName: string, version: string, osvId: string, severity: string, fixedVersion: string | null = null) => ({
  packageName,
  version,
  osvId,
  severity,
  summary: `${osvId} summary`,
  affectedRange: fixedVersion ? `<${fixedVersion}` : null,
  fixedVersion,
});

/** npm-basic scanned: three findings, and ms couldn't be checked. */
async function finishedScan(built: Built) {
  const project = await createProject(built.alice);
  const res = await built.alice.post(`/api/projects/${project.id}/scans`).attach("lockfile", NPM_BASIC, "package-lock.json").expect(202);
  const scanId = res.body.scan.id as string;
  built.projects.finishScan(scanId, {
    status: "PARTIAL",
    findings: [
      advisory("lodash", "4.17.20", "GHSA-med", "MEDIUM", "4.17.21"),
      advisory("debug", "2.6.9", "GHSA-unknown", "UNKNOWN"),
      advisory("lodash", "4.17.20", "GHSA-high", "HIGH", "4.17.21"),
    ],
    unchecked: ["ms"],
  });
  return { project, scanId };
}

describe("GET /api/scans/:scanId (tracker 12.1)", () => {
  it("gives the scan's status, project, package counts and findings per severity", async () => {
    const built = await aliceAndBob();
    const { project, scanId } = await finishedScan(built);

    const res = await built.alice.get(`/api/scans/${scanId}`).expect(200);

    expect(res.body.scan).toEqual({
      id: scanId,
      projectId: project.id,
      projectName: "shop-api",
      status: "PARTIAL",
      sourceFileName: "package-lock.json",
      createdAt: expect.any(String),
      completedAt: expect.any(String),
      errorMessage: null,
      packages: { total: 4, direct: 3, unchecked: 1, skipped: 0 },
      severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 1, LOW: 0, UNKNOWN: 1 },
      findingCount: 3,
      source: null,
    });
  });

  it("gives a queued scan with no findings yet", async () => {
    const built = await aliceAndBob();
    const project = await createProject(built.alice);
    const upload = await built.alice.post(`/api/projects/${project.id}/scans`).attach("lockfile", NPM_BASIC, "package-lock.json");

    const res = await built.alice.get(`/api/scans/${upload.body.scan.id}`).expect(200);

    expect(res.body.scan).toMatchObject({ status: "PENDING", completedAt: null, findingCount: 0, packages: { total: 4, direct: 3 } });
  });

  it("needs a session, and gives the same 404 for another user's scan and an unknown one", async () => {
    const built = await aliceAndBob();
    const { scanId } = await finishedScan(built);

    expect((await request(buildTestApp().app).get(`/api/scans/${scanId}`)).status).toBe(401);
    for (const id of [scanId, UNKNOWN_ID]) {
      const res = await built.bob.get(`/api/scans/${id}`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
  });
});

describe("GET /api/scans/:scanId/findings (tracker 12.1)", () => {
  it("lists findings most severe first, with the package, advisory, range and fix; no made-up score", async () => {
    const built = await aliceAndBob();
    const { scanId } = await finishedScan(built);

    const res = await built.alice.get(`/api/scans/${scanId}/findings`).expect(200);

    expect(res.body.findings.map((f: { osvId: string }) => f.osvId)).toEqual(["GHSA-high", "GHSA-med", "GHSA-unknown"]);
    expect(res.body.findings[0]).toEqual({
      id: expect.any(String),
      severity: "HIGH",
      packageName: "lodash",
      version: "4.17.20",
      isDirect: true,
      isDev: false,
      path: "node_modules/lodash",
      osvId: "GHSA-high",
      summary: "GHSA-high summary",
      affectedRange: "<4.17.21",
      fixedVersion: "4.17.21",
      via: ["lodash"],
    });
    // Unknown severity and no fix stay as the advisory gave them (guide D3).
    expect(res.body.findings[2]).toMatchObject({ severity: "UNKNOWN", fixedVersion: null });
  });

  it("filters by one or more severities, in any case", async () => {
    const built = await aliceAndBob();
    const { scanId } = await finishedScan(built);

    const high = await built.alice.get(`/api/scans/${scanId}/findings?severity=HIGH`).expect(200);
    const several = await built.alice.get(`/api/scans/${scanId}/findings?severity=critical,unknown,high`).expect(200);

    expect(high.body.findings.map((f: { osvId: string }) => f.osvId)).toEqual(["GHSA-high"]);
    expect(several.body.findings.map((f: { osvId: string }) => f.osvId)).toEqual(["GHSA-high", "GHSA-unknown"]);
  });

  it("returns 400 for a severity that doesn't exist", async () => {
    const built = await aliceAndBob();
    const { scanId } = await finishedScan(built);

    for (const query of ["?severity=SEVERE", "?severity=", "?severity=HIGH,", "?severity=HIGH&severity=LOW"]) {
      const res = await built.alice.get(`/api/scans/${scanId}/findings${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body).toEqual({
        error: "Invalid input",
        details: [{ field: "severity", message: "Use CRITICAL, HIGH, MEDIUM, LOW or UNKNOWN, separated by commas." }],
      });
    }
  });

  it("gives the same 404 for another user's scan and an unknown one", async () => {
    const built = await aliceAndBob();
    const { scanId } = await finishedScan(built);

    for (const id of [scanId, UNKNOWN_ID]) expect((await built.bob.get(`/api/scans/${id}/findings`)).status).toBe(404);
  });
});
