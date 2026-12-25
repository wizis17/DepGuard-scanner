import { readFileSync } from "node:fs";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createMemoryConnectionStore } from "../../test/memory-connection-store.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";
import { buildTestApp } from "../../test/build-app.js";
import { GitHubApiError, type GitHubApi, type GitHubProblem, type LockfileList } from "./github-api.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
const SHA = "d".repeat(40);
const fixture = (path: string) => readFileSync(new URL(`../../../../test-fixtures/${path}`, import.meta.url));
/** Real npm output: 4 packages, 3 of them direct. */
const NPM_BASIC = fixture("npm-basic/package-lock.json");
const NPM_V1 = fixture("npm-v1/package-lock.json");

const LIST: LockfileList = { repo: "octo/shop", branch: "main", commit: SHA, lockfiles: ["package-lock.json", "packages/web/package-lock.json"], truncated: false };

/** A GitHub API that answers from `files` (path → bytes; missing = no such file) and records every call. */
function stubApi(options: { list?: LockfileList; files?: Record<string, Buffer>; problem?: GitHubProblem } = {}) {
  const fail = () => {
    if (options.problem) throw new GitHubApiError(options.problem);
  };
  const api = {
    findLockfiles: vi.fn(async () => {
      fail();
      return options.list ?? LIST;
    }),
    readFile: vi.fn(async (_repo, _commit, path: string) => {
      fail();
      return options.files?.[path] ?? null;
    }),
    listRepos: vi.fn(async () => []),
  } satisfies GitHubApi;
  const callCount = () => api.findLockfiles.mock.calls.length + api.readFile.mock.calls.length + api.listRepos.mock.calls.length;
  return { api, callCount };
}

async function setUp(stub = stubApi(), limits: { importLimit?: number; anonymousImportLimit?: number } = {}) {
  const connections = createMemoryConnectionStore();
  const built = await aliceAndBob({ githubApi: stub.api, connections, connect: CONNECT, importLimit: 100, anonymousImportLimit: 100, ...limits });
  const project = await createProject(built.alice);
  const aliceId = (await built.alice.get("/api/auth/me")).body.user.id as string;
  return { ...built, project, aliceId, connections, stub };
}

/** "Connect GitHub" as server.ts gives it when it is set up; these tests never go through it. */
const CONNECT = { authorizeUrl: () => "https://github.com/", connect: async () => "failed" as const, revoke: async () => {} };

const lockfilesUrl = (projectId: string) => `/api/projects/${projectId}/github/lockfiles`;
const scansUrl = (projectId: string) => `/api/projects/${projectId}/github/scans`;
const scanBody = (path = "packages/web/package-lock.json") => ({ repo: "octo/shop", branch: "main", commit: SHA, path });

describe("POST /api/projects/:projectId/github/lockfiles (tracker 13.4, D49)", () => {
  it("finds the lockfiles of a pasted public repo, without a token for an account that isn't connected", async () => {
    const { alice, project, stub } = await setUp();

    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "https://github.com/octo/shop" }).expect(200);

    expect(res.body).toEqual(LIST);
    expect(stub.api.findLockfiles).toHaveBeenCalledWith({ owner: "octo", name: "shop" }, null, null);
  });

  it("passes the branch, and uses the account's token when it has connected GitHub", async () => {
    const { alice, project, stub, connections, aliceId } = await setUp();
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: "gho_alice" });

    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop", branch: "dev" }).expect(200);

    expect(stub.api.findLockfiles).toHaveBeenCalledWith({ owner: "octo", name: "shop" }, "dev", "gho_alice");
  });

  it("treats an empty branch as the default branch", async () => {
    const { alice, project, stub } = await setUp();
    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop", branch: "  " }).expect(200);
    expect(stub.api.findLockfiles).toHaveBeenCalledWith({ owner: "octo", name: "shop" }, null, null);
  });

  it("refuses a link that isn't a GitHub repo, before calling GitHub", async () => {
    const { alice, project, stub } = await setUp();

    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "https://evil.com/github.com/a/b" }).expect(400);

    expect(res.body).toEqual({
      error: "Invalid input",
      details: [{ field: "repo", message: "Paste a GitHub repository link, like https://github.com/owner/repo." }],
    });
    expect(stub.callCount()).toBe(0);
  });

  it("refuses a bad branch name", async () => {
    const { alice, project } = await setUp();
    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop", branch: "a..b" }).expect(400);
    expect(res.body.details).toEqual([{ field: "branch", message: "That isn't a valid branch name." }]);
  });

  it("says so when the branch has no lockfile", async () => {
    const { alice, project } = await setUp(stubApi({ list: { ...LIST, lockfiles: [] } }));
    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(400);
    expect(res.body.details).toEqual([
      { field: "repo", message: "No package-lock.json in this branch. DepGuard scans npm projects that commit their lockfile." },
    ]);
  });

  it.each<[GitHubProblem, number, object]>([
    [
      { kind: "repo-not-found" },
      400,
      { error: "Invalid input", details: [{ field: "repo", message: "We couldn't find that repository. It may be private: DepGuard reads public repositories only." }] },
    ],
    [{ kind: "branch-not-found" }, 400, { error: "Invalid input", details: [{ field: "branch", message: "That branch doesn't exist in this repository." }] }],
    [
      { kind: "rate-limited", resetAt: new Date("2026-01-01T00:00:00Z") },
      429,
      { error: "GitHub's request limit is used up until 00:00 UTC. Connect GitHub to get your own limit." },
    ],
    [{ kind: "rate-limited", resetAt: null }, 429, { error: "GitHub's request limit is used up. Try again later. Connect GitHub to get your own limit." }],
    [{ kind: "unavailable" }, 502, { error: "GitHub didn't answer. Try again." }],
  ])("answers GitHub's %j", async (problem, status, body) => {
    const { alice, project } = await setUp(stubApi({ problem }));
    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(status);
    expect(res.body).toEqual(body);
  });

  it("leaves out the connect hint for an account that is connected", async () => {
    const { alice, project, connections, aliceId } = await setUp(stubApi({ problem: { kind: "rate-limited", resetAt: new Date("2026-01-01T13:05:00Z") } }));
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: "gho_alice" });

    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(429);

    expect(res.body).toEqual({ error: "GitHub's request limit is used up until 13:05 UTC." });
  });

  it("leaves out the connect hint when connecting isn't set up on this server", async () => {
    const { api } = stubApi({ problem: { kind: "rate-limited", resetAt: new Date("2026-01-01T13:05:00Z") } });
    const { alice } = await aliceAndBob({ githubApi: api });
    const project = await createProject(alice);

    for (const url of [lockfilesUrl(project.id), "/api/github/lockfiles"]) {
      const res = await alice.post(url).send({ repo: "octo/shop" }).expect(429);
      expect(res.body).toEqual({ error: "GitHub's request limit is used up until 13:05 UTC." });
    }
  });

  it("forgets a token GitHub no longer accepts and asks the person to connect again", async () => {
    const { alice, project, connections, aliceId } = await setUp(stubApi({ problem: { kind: "unauthorized" } }));
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: "gho_revoked" });

    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(409);

    expect(res.body).toEqual({ error: "Your GitHub connection has expired. Connect again." });
    expect(await connections.get(aliceId)).toBeNull();
  });
});

describe("POST /api/projects/:projectId/github/scans (tracker 13.4, D49)", () => {
  it("reads the lockfile and the package.json beside it at the commit, then queues a normal scan", async () => {
    const stub = stubApi({ files: { "packages/web/package-lock.json": NPM_BASIC, "packages/web/package.json": Buffer.from('{"name":"web"}') } });
    const { alice, project, started } = await setUp(stub);

    const res = await alice.post(scansUrl(project.id)).send(scanBody()).expect(202);

    expect(res.body).toEqual({
      scan: {
        id: expect.any(String),
        status: "PENDING",
        sourceFileName: "packages/web/package-lock.json",
        createdAt: expect.any(String),
        completedAt: null,
        findingCount: 0,
        source: { repo: "octo/shop", ref: "main", commit: SHA },
      },
      inventory: { packages: 4, direct: 3, skipped: [] },
      warnings: expect.any(Array),
    });
    expect(started).toEqual([res.body.scan.id]);
    expect(stub.api.readFile.mock.calls.map((c) => c[2])).toEqual(["packages/web/package-lock.json", "packages/web/package.json"]);
    expect(stub.api.readFile.mock.calls[0]!.slice(0, 2)).toEqual([{ owner: "octo", name: "shop" }, SHA]);
    const listed = (await alice.get(`/api/projects/${project.id}`)).body.project.scans;
    expect(listed[0]).toEqual(res.body.scan);
  });

  it("reads package.json from the root for the root lockfile, and scans a v2+ lockfile without one", async () => {
    const stub = stubApi({ files: { "package-lock.json": NPM_BASIC } });
    const { alice, project } = await setUp(stub);

    await alice.post(scansUrl(project.id)).send(scanBody("package-lock.json")).expect(202);

    expect(stub.api.readFile.mock.calls.map((c) => c[2])).toEqual(["package-lock.json", "package.json"]);
  });

  // An upload says "choose" or "remove" a file. Here the files are in the repository, so the advice is
  // about the repository, and the message names the file: there are no file cards to show it under.
  it.each<[string, Record<string, string | Buffer>, { field: string; message: string }]>([
    [
      "a v1 lockfile with no package.json",
      { "package-lock.json": NPM_V1 },
      {
        field: "manifest",
        message:
          "This package-lock.json is version 1, which doesn't say which packages you added yourself, and there is no package.json beside it. Add package.json to the repository, then scan again.",
      },
    ],
    [
      "a lockfile that isn't valid",
      { "package-lock.json": "{ not json" },
      { field: "lockfile", message: 'package-lock.json isn\'t valid JSON (line 1: unexpected "n").' },
    ],
    [
      "a package.json that isn't valid",
      { "package-lock.json": NPM_BASIC, "package.json": "{ not json" },
      { field: "manifest", message: 'package.json isn\'t valid JSON (line 1: unexpected "n"). Fix it in the repository, then scan again.' },
    ],
    [
      "an empty package.json",
      { "package-lock.json": NPM_BASIC, "package.json": "" },
      { field: "manifest", message: "package.json is empty. Fix it in the repository, then scan again." },
    ],
    [
      "a lockfile saved as package.json",
      { "package-lock.json": NPM_BASIC, "package.json": NPM_BASIC },
      { field: "manifest", message: "package.json is really a package-lock.json. Fix it in the repository, then scan again." },
    ],
    [
      "a package.json with text the database can't keep",
      { "package-lock.json": NPM_BASIC, "package.json": '{"dependencies":{"bad\\u0000name":"1.0.0"}}' },
      { field: "manifest", message: "package.json has characters npm never writes. Fix it in the repository, then scan again." },
    ],
  ])("says what to do in the repository about %s", async (_name, files, problem) => {
    const { alice, project } = await setUp(stubApi({ files: Object.fromEntries(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)])) }));
    const res = await alice.post(scansUrl(project.id)).send(scanBody("package-lock.json")).expect(400);
    expect(res.body.details).toEqual([problem]);
  });

  it("says so when the lockfile is gone at that commit", async () => {
    const { alice, project } = await setUp(stubApi({ files: {} }));
    const res = await alice.post(scansUrl(project.id)).send(scanBody("package-lock.json")).expect(400);
    expect(res.body.details).toEqual([
      { field: "repo", message: "No package-lock.json in this branch. DepGuard scans npm projects that commit their lockfile." },
    ]);
  });

  it("refuses a file over 5 MB with the upload's message", async () => {
    const { alice, project } = await setUp(stubApi({ problem: { kind: "too-large" } }));
    const res = await alice.post(scansUrl(project.id)).send(scanBody()).expect(413);
    expect(res.body).toEqual({ error: "File too large", details: [{ field: "lockfile", message: "This file is over the 5 MB limit." }] });
  });

  it.each([
    ["a bad commit", { commit: "abc" }, "commit"],
    ["a path outside the repo", { path: "../package-lock.json" }, "path"],
    ["a path inside node_modules", { path: "node_modules/a/package-lock.json" }, "path"],
    ["a bad branch", { branch: "a b" }, "branch"],
    ["a bad repo", { repo: "https://evil.com/x/y" }, "repo"],
  ])("refuses %s before calling GitHub", async (_name, change, field) => {
    const { alice, project, stub } = await setUp();
    const res = await alice.post(scansUrl(project.id)).send({ ...scanBody(), ...change }).expect(400);
    expect(res.body.details.map((d: { field: string }) => d.field)).toEqual([field]);
    expect(stub.callCount()).toBe(0);
  });
});

describe("GitHub import: who may use it (tracker 13.4, D49)", () => {
  it.each([lockfilesUrl, scansUrl])("answers 401 without a session (%#)", async (url) => {
    const { app } = buildTestApp();
    const res = await request(app).post(url(UNKNOWN_ID)).send({ repo: "octo/shop" });
    expect(res.status).toBe(401);
  });

  it.each([lockfilesUrl, scansUrl])("answers 404 for someone else's project or an unknown one, and never calls GitHub (%#)", async (url) => {
    const { bob, project, stub } = await setUp();

    await bob.post(url(project.id)).send(scanBody()).expect(404);
    await bob.post(url(UNKNOWN_ID)).send(scanBody()).expect(404);

    expect(stub.callCount()).toBe(0);
  });

  it("limits each person's imports without a connection, so one person can't spend GitHub's shared limit", async () => {
    const { alice, bob, project } = await setUp(stubApi(), { anonymousImportLimit: 2 });
    const bobProject = await createProject(bob);

    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(200);
    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(200);
    const res = await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(429);

    expect(res.body).toEqual({ error: "Too many GitHub imports. Try again later." });
    await bob.post(lockfilesUrl(bobProject.id)).send({ repo: "octo/shop" }).expect(200); // a separate count
  });

  it("gives a connected account the larger limit: it spends its own GitHub quota", async () => {
    const { alice, project, connections, aliceId } = await setUp(stubApi(), { importLimit: 3, anonymousImportLimit: 1 });
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: "gho_alice" });

    for (let i = 0; i < 3; i++) await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(200);
    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(429);
  });

  it("doesn't count requests refused before GitHub is asked", async () => {
    const { alice, project } = await setUp(stubApi(), { anonymousImportLimit: 1 });

    await alice.post(lockfilesUrl(project.id)).send({ repo: "not a link" }).expect(400);
    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop", branch: "a..b" }).expect(400);
    await alice.post(scansUrl(project.id)).send({ ...scanBody(), commit: "abc" }).expect(400);

    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(200);
  });
});

describe("POST /api/github/lockfiles: Scan a repo from the Projects page (tracker 13.5)", () => {
  const url = "/api/github/lockfiles";

  it("finds a repo's lockfiles without a project, so nothing is made for a repo that can't be scanned", async () => {
    const { alice, stub, connections, aliceId } = await setUp();

    const res = await alice.post(url).send({ repo: "https://github.com/octo/shop" }).expect(200);
    expect(res.body).toEqual(LIST);
    expect(stub.api.findLockfiles).toHaveBeenLastCalledWith({ owner: "octo", name: "shop" }, null, null);

    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: "gho_alice" });
    await alice.post(url).send({ repo: "octo/shop", branch: "dev" }).expect(200);
    expect(stub.api.findLockfiles).toHaveBeenLastCalledWith({ owner: "octo", name: "shop" }, "dev", "gho_alice");
  });

  it("gives the same answers as the project route for a bad link, no lockfile and GitHub's problems", async () => {
    const { alice, stub } = await setUp();
    const bad = await alice.post(url).send({ repo: "https://evil.com/github.com/a/b" }).expect(400);
    expect(bad.body.details).toEqual([{ field: "repo", message: "Paste a GitHub repository link, like https://github.com/owner/repo." }]);
    expect(stub.callCount()).toBe(0);

    const empty = await setUp(stubApi({ list: { ...LIST, lockfiles: [] } }));
    const none = await empty.alice.post(url).send({ repo: "octo/shop" }).expect(400);
    expect(none.body.details[0].field).toBe("repo");

    const down = await setUp(stubApi({ problem: { kind: "unavailable" } }));
    expect((await down.alice.post(url).send({ repo: "octo/shop" }).expect(502)).body).toEqual({ error: "GitHub didn't answer. Try again." });
  });

  it("answers 401 without a session, before calling GitHub", async () => {
    const stub = stubApi();
    const { app } = buildTestApp({}, { githubApi: stub.api });
    await request(app).post(url).send({ repo: "octo/shop" }).expect(401);
    expect(stub.callCount()).toBe(0);
  });

  it("shares the hourly count with the project routes", async () => {
    const { alice, project } = await setUp(stubApi(), { anonymousImportLimit: 2 });

    await alice.post(url).send({ repo: "octo/shop" }).expect(200);
    await alice.post(lockfilesUrl(project.id)).send({ repo: "octo/shop" }).expect(200);
    await alice.post(url).send({ repo: "octo/shop" }).expect(429);
    await alice.post(url).send({ repo: "not a link" }).expect(400); // refused before GitHub: not counted, still answered
  });

  it("works when connecting GitHub isn't set up", async () => {
    const stub = stubApi();
    const built = await aliceAndBob({ githubApi: stub.api, importLimit: 100, anonymousImportLimit: 100 });
    await built.alice.post(url).send({ repo: "octo/shop" }).expect(200);
  });
});
