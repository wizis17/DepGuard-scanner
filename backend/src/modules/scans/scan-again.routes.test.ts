import { readFileSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
const fixture = (path: string) => readFileSync(new URL(`../../../../test-fixtures/${path}`, import.meta.url));
/** Real npm output: debug 2.6.9, lodash 4.17.20 and @types/ms 0.7.34 (dev) are direct; ms 2.0.0 is transitive. */
const NPM_BASIC = fixture("npm-basic/package-lock.json");

type Built = Awaited<ReturnType<typeof aliceAndBob>>;
type Files = { lockfile: Buffer; manifest?: Buffer };

const lodash = {
  packageName: "lodash",
  version: "4.17.20",
  osvId: "GHSA-high",
  severity: "HIGH",
  summary: "Command injection",
  affectedRange: "<4.17.21",
  fixedVersion: "4.17.21",
};

/** A project with one uploaded scan; `finish` says how the scan run ended (undefined: still queued). */
async function uploadedScan(built: Built, finish?: "COMPLETED" | "PARTIAL" | "FAILED", files: Files = { lockfile: NPM_BASIC }) {
  const project = await createProject(built.alice);
  const upload = built.alice.post(`/api/projects/${project.id}/scans`).attach("lockfile", files.lockfile, "package-lock.json");
  const res = await (files.manifest ? upload.attach("manifest", files.manifest, "package.json") : upload).expect(202);
  const scanId = res.body.scan.id as string;
  if (finish) built.projects.finishScan(scanId, { status: finish, findings: finish === "FAILED" ? [] : [lodash], unchecked: finish === "PARTIAL" ? ["ms"] : [] });
  return { project, scanId };
}

describe("POST /api/scans/:scanId/rescan (tracker 12.4, D39)", () => {
  it("returns 401 without a session", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post(`/api/scans/${UNKNOWN_ID}/rescan`);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in required" });
  });

  it("keeps where a GitHub import came from (tracker 13.4, D49)", async () => {
    const built = await aliceAndBob();
    const project = await createProject(built.alice);
    const source = { repo: "octo/shop", ref: "main", commit: "b".repeat(40) };
    const aliceId = (await built.alice.get("/api/auth/me")).body.user.id as string;
    const earlier = await built.projects.store.addScan(project.id, aliceId, { sourceFileName: "package-lock.json", dependencies: [], source });
    built.projects.finishScan(earlier!.id, { status: "COMPLETED", findings: [], unchecked: [] });

    const res = await built.alice.post(`/api/scans/${earlier!.id}/rescan`).expect(202);

    expect(res.body.scan.source).toEqual(source);
    expect((await built.alice.get(`/api/scans/${res.body.scan.id}`)).body.scan.source).toEqual(source);
  });

  it("queues a new scan of the same project with the earlier scan's file name, and answers 202", async () => {
    const built = await aliceAndBob();
    const { project, scanId } = await uploadedScan(built, "COMPLETED");

    const res = await built.alice.post(`/api/scans/${scanId}/rescan`).expect(202);

    expect(res.body.scan).toEqual({
      id: expect.any(String),
      status: "PENDING",
      sourceFileName: "package-lock.json",
      createdAt: expect.any(String),
      completedAt: null,
      findingCount: 0,
      source: null,
    });
    expect(res.body.scan.id).not.toBe(scanId);
    const history = (await built.alice.get(`/api/projects/${project.id}`)).body.project.scans;
    expect(history.map((s: { id: string }) => s.id)).toEqual([res.body.scan.id, scanId]); // newest first
  });

  it("starts the scan run for the new scan, and not for the old one", async () => {
    const built = await aliceAndBob();
    const { scanId } = await uploadedScan(built, "COMPLETED");
    built.started.length = 0;

    const res = await built.alice.post(`/api/scans/${scanId}/rescan`).expect(202);

    expect(built.started).toEqual([res.body.scan.id]);
  });

  it("gives the new scan the same packages, with nothing checked yet and no findings carried over", async () => {
    const built = await aliceAndBob();
    const { scanId } = await uploadedScan(built, "PARTIAL"); // ms couldn't be checked, lodash has a finding

    const rescanId = (await built.alice.post(`/api/scans/${scanId}/rescan`).expect(202)).body.scan.id as string;

    const before = (await built.alice.get(`/api/scans/${scanId}/dependencies`)).body.dependencies;
    const after = (await built.alice.get(`/api/scans/${rescanId}/dependencies`)).body.dependencies;
    const key = (d: { name: string; version: string; isDirect: boolean; isDev: boolean; path: string }) => [d.name, d.version, d.isDirect, d.isDev, d.path];
    expect(after.map(key)).toEqual(before.map(key));
    expect(after.map((d: { uncheckedReason: string | null }) => d.uncheckedReason)).toEqual([null, null, null, null]);
    expect(before.some((d: { uncheckedReason: string | null }) => d.uncheckedReason !== null)).toBe(true);
    expect((await built.alice.get(`/api/scans/${rescanId}/findings`)).body.findings).toEqual([]);
    // The earlier scan is left as it was.
    expect((await built.alice.get(`/api/scans/${scanId}`)).body.scan).toMatchObject({ status: "PARTIAL", findingCount: 1 });
  });

  it("keeps the skipped entries and the package.json warnings, so a scan again is as partial as the upload", async () => {
    const built = await aliceAndBob();
    const edge = await uploadedScan(built, "PARTIAL", { lockfile: fixture("npm-edge-cases/package-lock.json"), manifest: fixture("npm-edge-cases/package.json") });
    const outOfSync = await uploadedScan(built, "COMPLETED", { lockfile: fixture("npm-out-of-sync/package-lock.json"), manifest: fixture("npm-out-of-sync/package.json") });
    expect(built.projects.savedScan(edge.scanId)!.skipped).toHaveLength(1);
    expect(built.projects.savedScan(outOfSync.scanId)!.warnings).toHaveLength(4);

    for (const { scanId } of [edge, outOfSync]) {
      const res = await built.alice.post(`/api/scans/${scanId}/rescan`).expect(202);
      expect(built.projects.savedScan(res.body.scan.id)).toEqual(built.projects.savedScan(scanId));
    }
    // The skipped entry still counts on the new scan, so the scan run will finish it as PARTIAL.
    const again = (await built.alice.post(`/api/scans/${edge.scanId}/rescan`).expect(202)).body.scan.id as string;
    expect((await built.alice.get(`/api/scans/${again}`)).body.scan.packages.skipped).toBe(1);
  });

  it("can be run on a scan that finished with gaps (PARTIAL) or stopped (FAILED), not only a completed one", async () => {
    for (const finish of ["PARTIAL", "FAILED"] as const) {
      const built = await aliceAndBob();
      const { scanId } = await uploadedScan(built, finish);
      await built.alice.post(`/api/scans/${scanId}/rescan`).expect(202);
    }
  });

  it("can be run on a scan that was itself a scan again", async () => {
    const built = await aliceAndBob();
    const { scanId } = await uploadedScan(built, "COMPLETED");
    const second = (await built.alice.post(`/api/scans/${scanId}/rescan`).expect(202)).body.scan.id as string;
    built.projects.finishScan(second, { status: "COMPLETED", findings: [] });

    const res = await built.alice.post(`/api/scans/${second}/rescan`).expect(202);

    expect((await built.alice.get(`/api/scans/${res.body.scan.id}`)).body.scan.packages.total).toBe(4);
  });

  it("works for a scan made from a lockfile v1 with its package.json too", async () => {
    const built = await aliceAndBob();
    const { scanId } = await uploadedScan(built, "COMPLETED", { lockfile: fixture("npm-v1/package-lock.json"), manifest: fixture("npm-v1/package.json") });

    const res = await built.alice.post(`/api/scans/${scanId}/rescan`).expect(202);

    expect((await built.alice.get(`/api/scans/${res.body.scan.id}`)).body.scan.packages).toMatchObject({ total: 6, direct: 5 });
  });

  it("refuses with 409 while the scan is still queued, and starts nothing", async () => {
    const built = await aliceAndBob();
    const { project, scanId } = await uploadedScan(built); // still PENDING
    built.started.length = 0;

    const res = await built.alice.post(`/api/scans/${scanId}/rescan`);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "This scan hasn't finished yet. Wait for it to end, then scan again." });
    expect(built.started).toEqual([]);
    expect((await built.alice.get(`/api/projects/${project.id}`)).body.project.scans).toHaveLength(1);
  });

  it("returns the same 404 for another user's scan, an unknown id, a non-UUID and a project id, and starts nothing", async () => {
    const built = await aliceAndBob();
    const { project, scanId } = await uploadedScan(built, "COMPLETED");
    built.started.length = 0;

    for (const id of [scanId, UNKNOWN_ID, "not-a-uuid", project.id]) {
      const res = await built.bob.post(`/api/scans/${id}/rescan`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
    expect((await built.alice.post(`/api/scans/${project.id}/rescan`)).status).toBe(404);
    expect(built.started).toEqual([]);
    expect((await built.alice.get(`/api/projects/${project.id}`)).body.project.scans).toHaveLength(1);
  });
});
