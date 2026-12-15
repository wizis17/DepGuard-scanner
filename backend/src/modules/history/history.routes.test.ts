import { readFileSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
/** Real npm output: debug 2.6.9, lodash 4.17.20, ms 2.0.0, @types/ms 0.7.34. */
const NPM_BASIC = readFileSync(new URL("../../../../test-fixtures/npm-basic/package-lock.json", import.meta.url));

type Agent = request.Agent;
type Built = Awaited<ReturnType<typeof aliceAndBob>>;

async function upload(agent: Agent, projectId: string) {
  const res = await agent.post(`/api/projects/${projectId}/scans`).attach("lockfile", NPM_BASIC, "package-lock.json").expect(202);
  return res.body.scan.id as string;
}

const lodashAdvisory = (osvId: string, severity = "HIGH") => ({ packageName: "lodash", version: "4.17.20", osvId, severity, summary: `${osvId} summary` });

/** Two finished scans of one project: the first found GHSA-a and GHSA-b in lodash, the second GHSA-a and GHSA-c. */
async function twoScans(built: Built) {
  const project = await createProject(built.alice);
  const first = await upload(built.alice, project.id);
  built.projects.finishScan(first, { status: "COMPLETED", findings: [lodashAdvisory("GHSA-a"), lodashAdvisory("GHSA-b")] });
  const second = await upload(built.alice, project.id);
  built.projects.finishScan(second, { status: "COMPLETED", findings: [lodashAdvisory("GHSA-a"), lodashAdvisory("GHSA-c", "CRITICAL")] });
  return { project, first, second };
}

describe("GET /api/projects/:projectId/history (tracker 11.2)", () => {
  it("lists the project's scans newest first, with what changed since the previous one", async () => {
    const built = await aliceAndBob();
    const { project, first, second } = await twoScans(built);

    const res = await built.alice.get(`/api/projects/${project.id}/history`).expect(200);

    expect(res.body.scans).toEqual([
      expect.objectContaining({
        id: second,
        status: "COMPLETED",
        packageCount: 4,
        findingCount: 2,
        uncheckedCount: 0,
        previousScanId: first,
        sincePrevious: { new: 1, resolved: 1, notChecked: 0 },
      }),
      expect.objectContaining({ id: first, previousScanId: null, sincePrevious: null }),
    ]);
  });

  it("needs a session, and gives the same 404 for another user's project and an unknown one", async () => {
    const built = await aliceAndBob();
    const { project } = await twoScans(built);

    expect((await request(buildTestApp().app).get(`/api/projects/${project.id}/history`)).status).toBe(401);
    for (const id of [project.id, UNKNOWN_ID]) {
      const res = await built.bob.get(`/api/projects/${id}/history`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
  });
});

describe("GET /api/scans/:scanId/compare?with=:otherScanId (tracker 11.2)", () => {
  it("lists new and resolved findings between two scans of the same project", async () => {
    const built = await aliceAndBob();
    const { first, second } = await twoScans(built);

    const res = await built.alice.get(`/api/scans/${second}/compare?with=${first}`).expect(200);

    expect(res.body).toEqual({
      scan: { id: second, status: "COMPLETED", sourceFileName: "package-lock.json", createdAt: expect.any(String) },
      base: { id: first, status: "COMPLETED", sourceFileName: "package-lock.json", createdAt: expect.any(String) },
      new: [expect.objectContaining({ packageName: "lodash", osvId: "GHSA-c", severity: "CRITICAL", reason: "same-version" })],
      resolved: [expect.objectContaining({ packageName: "lodash", osvId: "GHSA-b", reason: "same-version" })],
      notChecked: [],
      unchanged: 1,
    });
  });

  it("returns 400 when the other scan is missing, not an id, or the same scan", async () => {
    const built = await aliceAndBob();
    const { second } = await twoScans(built);

    for (const query of ["", "?with=", "?with=not-a-uuid", `?with=${second}`, `?with=${second}&with=${second}`]) {
      const res = await built.alice.get(`/api/scans/${second}/compare${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body).toEqual({
        error: "Invalid input",
        details: [{ field: "with", message: "Choose another scan of this project to compare with." }],
      });
    }
  });

  it("returns the same 404 for a scan of another project, another user's scan, or an unknown one", async () => {
    const built = await aliceAndBob();
    const { second } = await twoScans(built);
    const otherProject = await createProject(built.alice, { name: "other" });
    const elsewhere = await upload(built.alice, otherProject.id);
    built.projects.finishScan(elsewhere, { status: "COMPLETED", findings: [] });
    const bobsProject = await createProject(built.bob);
    const bobs = await upload(built.bob, bobsProject.id);
    built.projects.finishScan(bobs, { status: "COMPLETED", findings: [] });

    for (const other of [elsewhere, bobs, UNKNOWN_ID]) {
      const res = await built.alice.get(`/api/scans/${second}/compare?with=${other}`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
    // And Bob can't compare Alice's scan with his own.
    expect((await built.bob.get(`/api/scans/${second}/compare?with=${bobs}`)).status).toBe(404);
  });

  it("returns 409 while either scan hasn't finished, since its findings aren't known yet", async () => {
    const built = await aliceAndBob();
    const { project, second } = await twoScans(built);
    const queued = await upload(built.alice, project.id);
    const failed = await upload(built.alice, project.id);
    built.projects.finishScan(failed, { status: "FAILED", findings: [] });

    for (const [scan, other] of [
      [queued, second],
      [second, queued],
      [failed, second],
    ]) {
      const res = await built.alice.get(`/api/scans/${scan}/compare?with=${other}`);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "Both scans must have finished (completed or partial) to compare them." });
    }
  });
});
