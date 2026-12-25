import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../build-app.js";
import { createMemoryConnectionStore } from "../memory-connection-store.js";
import { PROTECTED, PUBLIC, routesOf, type Ids } from "./routes.js";

const unused = async (): Promise<never> => {
  throw new Error("not used");
};

/** The app with every optional part switched on, so all of its routes exist. */
const fullApp = () =>
  buildTestApp(
    {},
    {
      github: { authorizeUrl: () => "https://github.com/", account: unused },
      connections: createMemoryConnectionStore(),
      connect: { authorizeUrl: () => "https://github.com/", connect: unused, revoke: async () => {} },
    },
  ).app;

const ids: Ids = { project: randomUUID(), scan: randomUUID(), otherScan: randomUUID(), finding: randomUUID() };

describe("who may use which route (tracker 14.3)", () => {
  it("knows every route the app has: a new one must be added here as protected or as public on purpose", () => {
    // POST /:projectId/scans is registered twice: replyAfterBody goes before the session check.
    const listed = [...PROTECTED.map((r) => r.route), ...PUBLIC, "POST /:projectId/scans"];
    expect(routesOf(fullApp()).sort()).toEqual(listed.sort());
  });

  it.each(PROTECTED)("$route answers 401 without a session", async ({ method, path, send }) => {
    const req = request(fullApp())[method](path(ids));
    const res = await (send ? send(req) : req);
    expect([res.status, res.body]).toEqual([401, { error: "Sign in required" }]);
  });

  it("lets no other website read answers with the person's cookie (CORS)", async () => {
    const res = await request(fullApp()).get("/api/health").set("Origin", "https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("sends the browser's safety headers and doesn't name its framework", async () => {
    const { headers } = await request(fullApp()).get("/api/health");
    expect(headers).toMatchObject({ "x-content-type-options": "nosniff", "x-frame-options": "SAMEORIGIN" });
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["x-powered-by"]).toBeUndefined();
  });
});
