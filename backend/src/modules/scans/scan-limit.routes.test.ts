import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";
import { buildTestApp } from "../../test/build-app.js";
import request from "supertest";
import type { GitHubApi } from "../github/github-api.js";

const LOCKFILE = readFileSync(new URL("../../../../test-fixtures/npm-basic/package-lock.json", import.meta.url));
const TOO_MANY = { error: "You've started too many scans in the last hour. Try again later." };
const REPO = { repo: "octo/shop", branch: "main", commit: "d".repeat(40), path: "package-lock.json" };

/** Alice with a project, Bob, and a GitHub whose every repo has one lockfile. */
async function setUp(limits: { scanLimit?: number; anonymousImportLimit?: number }) {
  const github = {
    findLockfiles: vi.fn(async () => ({ repo: REPO.repo, branch: REPO.branch, commit: REPO.commit, lockfiles: [REPO.path], truncated: false })),
    readFile: vi.fn(async (_repo, _commit, path: string) => (path === REPO.path ? LOCKFILE : null)),
    listRepos: vi.fn(async () => []),
  } satisfies GitHubApi;
  const built = await aliceAndBob({ githubApi: github, ...limits });
  const project = await createProject(built.alice);
  const upload = (agent = built.alice, projectId = project.id, file = LOCKFILE) =>
    agent.post(`/api/projects/${projectId}/scans`).attach("lockfile", file, "package-lock.json");
  const scanRepo = () => built.alice.post(`/api/projects/${project.id}/github/scans`).send(REPO);
  const again = (scanId: string) => built.alice.post(`/api/scans/${scanId}/rescan`);
  return { ...built, project, github, upload, scanRepo, again };
}

afterEach(() => void vi.useRealTimers());

describe("how many scans one person may start in an hour", () => {
  it("counts uploads, GitHub scans and \"Scan again\" together, for each person", async () => {
    const { bob, projects, started, github, upload, scanRepo, again } = await setUp({ scanLimit: 3 });
    const first = (await upload().expect(202)).body.scan.id as string;
    projects.finishScan(first, { status: "COMPLETED", findings: [] });
    await scanRepo().expect(202);
    await again(first).expect(202);
    const githubCalls = github.readFile.mock.calls.length;

    for (const res of [await upload(), await scanRepo(), await again(first)]) {
      expect([res.status, res.body]).toEqual([429, TOO_MANY]);
    }

    expect(started).toHaveLength(3);
    expect(github.readFile).toHaveBeenCalledTimes(githubCalls); // refused before GitHub is asked
    const bobProject = await createProject(bob);
    await upload(bob, bobProject.id).expect(202);
  });

  it("counts only scans that started", async () => {
    const { bob, project, projects, upload, scanRepo, again, github } = await setUp({ scanLimit: 2 });
    const first = (await upload().expect(202)).body.scan.id as string;

    await upload(undefined, undefined, Buffer.from("not json")).expect(400);
    await again(first).expect(409); // still queued
    github.readFile.mockResolvedValueOnce(null);
    await scanRepo().expect(400); // the lockfile is gone
    await upload(bob, project.id).expect(404); // someone else's project

    projects.finishScan(first, { status: "COMPLETED", findings: [] });
    await again(first).expect(202);
    await upload().expect(429);
  });

  it("stops \"Scan a repo\" before a project is made for a scan that can't start; looking isn't counted", async () => {
    const { alice, upload, github } = await setUp({ scanLimit: 1 });
    const find = () => alice.post("/api/github/lockfiles").send({ repo: "octo/shop" });
    await find().expect(200);
    await find().expect(200);
    await upload().expect(202);

    const res = await find();

    expect([res.status, res.body]).toEqual([429, TOO_MANY]);
    expect(github.findLockfiles).toHaveBeenCalledTimes(2);
  });

  it("doesn't use up GitHub imports with scans it refuses", async () => {
    const { alice, upload, scanRepo, project } = await setUp({ scanLimit: 1, anonymousImportLimit: 1 });
    await upload().expect(202);
    await scanRepo().expect(429);
    await alice.post(`/api/projects/${project.id}/github/lockfiles`).send({ repo: "octo/shop" }).expect(200);
  });

  it("lets the person scan again an hour later", async () => {
    const { upload } = await setUp({ scanLimit: 1 });
    await upload().expect(202);
    await upload().expect(429);

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60 * 1000 });

    await upload().expect(202);
  });

  it("allows 30 when nothing else is set, as on the real server", async () => {
    const { app } = buildTestApp({ scanLimit: undefined });
    const agent = request.agent(app);
    await agent.post("/api/auth/register").send({ name: "A", email: "a@example.com", password: "a-password" }).expect(201);
    const project = await createProject(agent);
    const upload = () => agent.post(`/api/projects/${project.id}/scans`).attach("lockfile", LOCKFILE, "package-lock.json");

    for (let i = 0; i < 30; i++) await upload().expect(202);
    await upload().expect(429);
  });
});
