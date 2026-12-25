import { randomBytes, randomUUID } from "node:crypto";
import type request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createOsvClient } from "../../modules/osv/osv-client.js";
import { createDbApp } from "../db-app.js";
import { connectTestDb, testDatabaseUrl } from "../test-db.js";

const url = testDatabaseUrl();
// PostgreSQL keeps neither of these: NUL in no text at all, half a surrogate pair not in JSON.
const NUL = String.fromCharCode(0);
const HALF = String.fromCharCode(0xd800);
const LOCKFILE_TEXT = "This lockfile has characters npm never writes. Run npm install to make a new one.";
const MANIFEST_TEXT = "This package.json has characters npm never writes. Fix it, or remove it to scan the lockfile alone.";

// Against PostgreSQL, because it is the database that refuses this text; a stand-in would take it.
describe.skipIf(!url)("text made to break the server (real database, tracker 14.3)", () => {
  let prisma: PrismaClient;
  let built: ReturnType<typeof createDbApp>;
  let alice: { agent: request.Agent; id: string };
  let project: string;

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    built = createDbApp(prisma);
    alice = await built.signUp("alice");
    project = (await alice.agent.post("/api/projects").send({ name: "shop" }).expect(201)).body.project.id;
  });
  afterAll(async () => {
    if (!prisma) return;
    await built?.cleanUp();
    await prisma.$disconnect();
  });

  const upload = (packages: object, manifest?: object) => {
    const req = alice.agent.post(`/api/projects/${project}/scans`).attach("lockfile", Buffer.from(JSON.stringify({ lockfileVersion: 3, packages })), "package-lock.json");
    return manifest ? req.attach("manifest", Buffer.from(JSON.stringify(manifest)), "package.json") : req;
  };
  const scanCount = () => prisma.scan.count({ where: { projectId: project } });

  it.each([
    ["the name at sign-up", "post", "/api/auth/register", { name: `a${NUL}b`, email: "nul@example.test", password: "a-password" }, "name"],
    ["a project's name", "post", "/api/projects", { name: `a${NUL}b` }, "name"],
    ["a project's description", "patch", "/api/projects/:project", { description: `a${NUL}b` }, "description"],
  ] as const)("refuses a NUL character in %s with 400", async (_what, method, path, body, field) => {
    const res = await alice.agent[method](path.replace(":project", project)).send(body);
    expect([res.status, res.body]).toEqual([400, { error: "Invalid input", details: [{ field, message: "This has a character that can't be saved. Type it again." }] }]);
  });

  it.each([
    ["a NUL in a package name", { [`node_modules/a${NUL}b`]: { version: "1.0.0" } }],
    ["a NUL in a version", { "node_modules/a": { version: `1.0.0${NUL}` } }],
    ["a NUL in an entry it would skip", { [`node_modules/a${NUL}b`]: {} }],
    ["half a character in an entry it would skip", { [`node_modules/a${HALF}`]: {} }],
    ["a NUL in the folder that needs a package", { [`packages/a${NUL}`]: { dependencies: { ms: "2" } }, "node_modules/ms": { version: "2.1.3" } }],
  ])("refuses a lockfile with %s, and queues nothing", async (_what, packages) => {
    const before = await scanCount();
    const res = await upload({ "": {}, ...packages });
    expect([res.status, res.body]).toEqual([400, { error: "Invalid input", details: [{ field: "lockfile", message: LOCKFILE_TEXT }] }]);
    expect(await scanCount()).toBe(before);
  });

  it("refuses a package.json whose warnings couldn't be saved, and queues nothing", async () => {
    const before = await scanCount();
    const res = await upload({ "": {}, "node_modules/ms": { version: "2.1.3" } }, { name: "shop", dependencies: { [`a${NUL}b`]: "1" } });
    expect([res.status, res.body]).toEqual([400, { error: "Invalid input", details: [{ field: "manifest", message: MANIFEST_TEXT }] }]);
    expect(await scanCount()).toBe(before);
  });

  it.each([
    ["name", { [`node_modules/${randomBytes(4500).toString("hex")}`]: { version: "1.0.0" } }],
    ["version", { "node_modules/a": { version: randomBytes(4500).toString("hex") } }],
  ])("scans the rest when a package's %s is far longer than npm allows, and lists that one as skipped", async (_what, long) => {
    const res = await upload({ "": {}, "node_modules/ms": { version: "2.1.3" }, ...long });
    expect(res.status).toBe(202);
    expect(res.body.inventory).toEqual({ packages: 1, direct: 0, skipped: [{ path: Object.keys(long)[0], reason: "malformed entry" }] });
  });

  it("treats names like __proto__ and constructor as plain package names", async () => {
    const packages = '{"":{"dependencies":{"__proto__":"1","constructor":"1"}},"node_modules/__proto__":{"version":"1.0.0"},"node_modules/constructor":{"version":"2.0.0"}}';
    const res = await alice.agent
      .post(`/api/projects/${project}/scans`)
      .attach("lockfile", Buffer.from(`{"lockfileVersion":3,"packages":${packages}}`), "package-lock.json")
      .expect(202);

    const saved = (await alice.agent.get(`/api/scans/${res.body.scan.id}/dependencies`).expect(200)).body.dependencies as { name: string; isDirect: boolean }[];
    expect(saved.map((d) => [d.name, d.isDirect])).toEqual([["__proto__", true], ["constructor", true]]);
    expect(({} as Record<string, unknown>).version).toBeUndefined();
  });

  it("keeps markup in a name as text: sent back as JSON, never as a page", async () => {
    const name = "<img src=x onerror=alert(1)>";
    const made = await alice.agent.post("/api/projects").send({ name }).expect(201);
    const res = await alice.agent.get(`/api/projects/${made.body.project.id}`).expect(200);
    expect(res.body.project.name).toBe(name);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
  });

  it.each(["branch", "path"])("refuses half a character in a GitHub %s with 400, before calling GitHub", async (field) => {
    const body = { repo: "octo/shop", branch: "main", commit: "c".repeat(40), path: "package-lock.json", [field]: field === "path" ? `a${HALF}/package-lock.json` : `a${HALF}` };
    // As \ud800 in the JSON: a string sent as UTF-8 can't hold it.
    const res = await alice.agent.post(`/api/projects/${project}/github/scans`).set("Content-Type", "application/json").send(JSON.stringify(body));
    expect(res.status).toBe(400);
    expect(res.body.details[0].field).toBe(field);
  });
});

describe("an advisory record with text the database can't keep (tracker 14.3)", () => {
  it("counts as unreadable, so only its packages are unchecked instead of the whole scan failing", async () => {
    const id = `GHSA-${randomUUID().slice(0, 4)}`;
    const fetch = vi.fn(async () => Response.json({ id, modified: "2026-01-01T00:00:00Z", details: `a${NUL}b` }));
    const found = await createOsvClient({ fetch, sleep: async () => {} }).getVulnerability(id);
    expect(found).toEqual({ ok: false, reason: "OSV sent a response DepGuard couldn't read" });
  });

  it("still takes a record that only writes about \\u0000", async () => {
    const record = { id: "GHSA-1", modified: "2026-01-01T00:00:00Z", details: "Send \\u0000 or \\ud800 in the name; emoji 🔒 are fine." };
    const found = await createOsvClient({ fetch: async () => Response.json(record) }).getVulnerability("GHSA-1");
    expect(found).toEqual({ ok: true, record });
  });
});
