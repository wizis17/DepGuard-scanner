import { randomUUID } from "node:crypto";
import type request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { TEST_JWT_SECRET } from "../build-app.js";
import { createDbApp } from "../db-app.js";
import { connectTestDb, testDatabaseUrl } from "../test-db.js";
import { PROTECTED, type Ids, type ProtectedRoute } from "./routes.js";

const url = testDatabaseUrl();
const GITHUB_TOKEN = "gho_a_token_that_must_stay_inside";
const LOCKFILE = Buffer.from(JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/ms": { version: "2.1.3" } } }));

// Every route, over HTTP, against PostgreSQL: the ownership check and the queries behind it together.
describe.skipIf(!url)("another person's data (real database, tracker 14.3)", () => {
  let prisma: PrismaClient;
  let built: ReturnType<typeof createDbApp>;
  let alice: { agent: request.Agent; id: string };
  let bob: { agent: request.Agent; id: string };
  let ids: Ids;
  let bobs: Ids;
  const osvId = `TEST-${randomUUID().slice(0, 8)}`;

  /** A project with two finished scans and one finding. */
  async function giveData(userId: string, vulnerabilityId: string): Promise<Ids> {
    const { id: project } = await prisma.project.create({ data: { userId, name: "private-name", description: "private-text" } });
    const scan = () => prisma.scan.create({ data: { projectId: project, sourceFileName: "package-lock.json", status: "COMPLETED", completedAt: new Date() } });
    const [first, second] = [await scan(), await scan()];
    const dependency = await prisma.dependency.create({
      data: { scanId: first.id, packageName: "private-package", version: "1.0.0", isDirect: true, lockfilePath: "node_modules/private-package", requiredBy: [""] },
    });
    const finding = await prisma.scanFinding.create({ data: { scanId: first.id, dependencyId: dependency.id, vulnerabilityId } });
    return { project, scan: first.id, otherScan: second.id, finding: finding.id };
  }

  const call = (agent: request.Agent, { method, path, send }: ProtectedRoute, on: Ids) => {
    const req = agent[method](path(on));
    return send ? send(req) : req;
  };

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    built = createDbApp(prisma, {
      findLockfiles: async () => ({ repo: "octo/shop", branch: "main", commit: "c".repeat(40), lockfiles: ["package-lock.json"], truncated: false }),
      readFile: async (_repo, _commit, path) => (path === "package-lock.json" ? LOCKFILE : null),
      listRepos: async () => [],
    });
    alice = await built.signUp("alice");
    bob = await built.signUp("bob");
    const { id: vulnerabilityId } = await prisma.vulnerability.create({ data: { osvId, record: { id: osvId, modified: "2026-01-01T00:00:00Z" } } });
    ids = await giveData(alice.id, vulnerabilityId);
    bobs = await giveData(bob.id, vulnerabilityId);
    await built.connections.save(alice.id, { githubUserId: "42", login: "alice", token: GITHUB_TOKEN });
  });

  afterAll(async () => {
    if (!prisma) return;
    await built?.cleanUp();
    await prisma.vulnerability.deleteMany({ where: { osvId } });
    await prisma.$disconnect();
  });

  it.each(PROTECTED.filter((r) => r.owned))("$route gives someone else the same 404 as an id that doesn't exist", async (route) => {
    const unknown: Ids = { project: randomUUID(), scan: randomUUID(), otherScan: randomUUID(), finding: randomUUID() };

    const theirs = await call(bob.agent, route, ids);
    const missing = await call(bob.agent, route, unknown);

    expect([theirs.status, theirs.body]).toEqual([404, { error: "Not found" }]);
    expect([missing.status, missing.body]).toEqual([404, { error: "Not found" }]);
  });

  it("changed nothing of hers and started nothing", async () => {
    const project = await prisma.project.findUniqueOrThrow({ where: { id: ids.project }, include: { scans: true } });
    expect(project).toMatchObject({ name: "private-name", description: "private-text", userId: alice.id });
    expect(project.scans.map((s) => s.id).sort()).toEqual([ids.scan, ids.otherScan].sort());
    expect(built.started).toEqual([]);
  });

  it("doesn't compare your own scan with someone else's", async () => {
    const res = await bob.agent.get(`/api/scans/${bobs.scan}/compare?with=${ids.scan}`);
    expect([res.status, res.body]).toEqual([404, { error: "Not found" }]);
  });

  it("lists only your own projects, and can't be told to use another owner", async () => {
    const made = await bob.agent.post("/api/projects").send({ name: "mine", userId: alice.id, id: ids.project }).expect(201);
    await bob.agent.patch(`/api/projects/${made.body.project.id}`).send({ name: "still mine", userId: alice.id }).expect(200);

    const row = await prisma.project.findUniqueOrThrow({ where: { id: made.body.project.id } });
    expect(row.userId).toBe(bob.id);
    const listed = (await bob.agent.get("/api/projects").expect(200)).body.projects as { id: string }[];
    expect(listed.map((p) => p.id).sort()).toEqual([made.body.project.id, bobs.project].sort());
  });

  // Also what makes the 404s above mean something: the same requests work for the owner.
  it("gives the owner each of them, and never a password hash, a GitHub token or a key", async () => {
    for (const route of PROTECTED) {
      const res = await call(alice.agent, route, ids);
      expect([route.route, res.status]).toEqual([route.route, route.ownerGets]);
      const sent = JSON.stringify(res.headers) + (res.text ?? "");
      for (const secret of ["argon2", "passwordHash", GITHUB_TOKEN, "tokenCiphertext", TEST_JWT_SECRET]) expect([route.route, sent.includes(secret)]).toEqual([route.route, false]);
    }
  });
});
