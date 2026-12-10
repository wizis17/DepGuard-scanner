import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
const LOCKFILE = Buffer.from(
  JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { dependencies: { zod: "^4.0.0", ansi: "1.0.0" } },
      "node_modules/zod": { version: "4.1.0" },
      "node_modules/ansi": { version: "1.0.0" },
      "node_modules/ansi/node_modules/zod": { version: "3.0.0" },
    },
  }),
);

async function uploadScan(agent: request.Agent) {
  const project = await createProject(agent);
  const res = await agent.post(`/api/projects/${project.id}/scans`).attach("lockfile", LOCKFILE, "package-lock.json").expect(202);
  return res.body.scan.id as string;
}

describe("GET /api/scans/:scanId/dependencies", () => {
  it("returns 401 without a session", async () => {
    const { app } = buildTestApp();
    const res = await request(app).get(`/api/scans/${UNKNOWN_ID}/dependencies`);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in required" });
  });

  it("lists the scan's packages sorted by name, with the direct copy before nested ones", async () => {
    const { alice } = await aliceAndBob();
    const scanId = await uploadScan(alice);

    const res = await alice.get(`/api/scans/${scanId}/dependencies`);

    expect(res.status).toBe(200);
    expect(res.body.dependencies.map((d: { name: string; version: string }) => `${d.name}@${d.version}`)).toEqual([
      "ansi@1.0.0",
      "zod@4.1.0",
      "zod@3.0.0",
    ]);
  });

  it("returns the same 404 for another user's scan, an unknown id and a non-UUID", async () => {
    const { alice, bob } = await aliceAndBob();
    const scanId = await uploadScan(alice);

    for (const id of [scanId, UNKNOWN_ID, "not-a-uuid"]) {
      const res = await bob.get(`/api/scans/${id}/dependencies`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
  });

  it("does not accept a project id as a scan id", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice.get(`/api/scans/${project.id}/dependencies`);
    expect(res.status).toBe(404);
  });
});
