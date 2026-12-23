import { describe, expect, it } from "vitest";
import { createGitHubApi, GitHubApiError, type GitHubProblem } from "./github-api.js";

const SHA = "c".repeat(40);
const REPO = { owner: "octo", name: "shop" };

type Call = { url: string; headers: Record<string, string> };
type Answer = Response | (() => Response) | "network-error";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const repoAnswer = json(200, { full_name: "octo/shop", default_branch: "main" });
const branchAnswer = json(200, { name: "main", commit: { sha: SHA } });
const treeAnswer = (tree: { path: string; type: string; size?: number }[], truncated = false) => json(200, { sha: "t", truncated, tree });

/** A fake api.github.com: answers by exact URL, records every call; anything unknown is a 404. */
function fakeGitHub(answers: Record<string, Answer>) {
  const calls: Call[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const answer = answers[url];
    if (answer === "network-error") throw new TypeError("fetch failed");
    if (answer === undefined) return json(404, { message: "Not Found" });
    return typeof answer === "function" ? answer() : answer.clone();
  }) as typeof globalThis.fetch;
  return { calls, fetch };
}

const API = "https://api.github.com";
const standard = {
  [`${API}/repos/octo/shop`]: repoAnswer,
  [`${API}/repos/octo/shop/branches/main`]: branchAnswer,
  [`${API}/repos/octo/shop/git/trees/${SHA}?recursive=1`]: treeAnswer([
    { path: "packages", type: "tree" },
    { path: "packages/web/package-lock.json", type: "blob", size: 10 },
    { path: "node_modules/a/package-lock.json", type: "blob", size: 10 },
    { path: "packages/web/node_modules/b/package-lock.json", type: "blob", size: 10 },
    { path: "package-lock.json", type: "blob", size: 10 },
    { path: "apps/api/package-lock.json", type: "blob", size: 10 },
    { path: "package.json", type: "blob", size: 10 },
    { path: "docs/my-package-lock.json", type: "blob", size: 10 },
    { path: "examples/package-lock.json", type: "tree" }, // a folder with a lockfile's name
  ]),
};

async function problemOf(promise: Promise<unknown>): Promise<GitHubProblem> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(GitHubApiError);
  return (error as GitHubApiError).problem;
}

describe("GitHub REST client: finding lockfiles (tracker 13.4, D49)", () => {
  it("uses the default branch, pins its commit, and lists the lockfiles root first, never inside node_modules", async () => {
    const fake = fakeGitHub(standard);

    const list = await createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null);

    expect(list).toEqual({
      repo: "octo/shop",
      branch: "main",
      commit: SHA,
      lockfiles: ["package-lock.json", "apps/api/package-lock.json", "packages/web/package-lock.json"],
      truncated: false,
    });
    expect(fake.calls.map((c) => c.url)).toEqual([
      `${API}/repos/octo/shop`,
      `${API}/repos/octo/shop/branches/main`,
      `${API}/repos/octo/shop/git/trees/${SHA}?recursive=1`,
    ]);
  });

  it("offers only the root lockfile when GitHub cut the tree short", async () => {
    const fake = fakeGitHub({
      ...standard,
      [`${API}/repos/octo/shop/git/trees/${SHA}?recursive=1`]: treeAnswer(
        [
          { path: "package-lock.json", type: "blob" },
          { path: "packages/web/package-lock.json", type: "blob" },
        ],
        true,
      ),
    });

    const list = await createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null);

    expect(list).toMatchObject({ lockfiles: ["package-lock.json"], truncated: true });
  });

  it("offers nothing from a cut-short tree when the root folder has no lockfile either", async () => {
    const fake = fakeGitHub({
      ...standard,
      [`${API}/repos/octo/shop/git/trees/${SHA}?recursive=1`]: treeAnswer([{ path: "packages/web/package-lock.json", type: "blob" }], true),
      [`${API}/repos/octo/shop/git/trees/${SHA}`]: treeAnswer([{ path: "package.json", type: "blob" }]),
    });

    expect(await createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null)).toMatchObject({ lockfiles: [], truncated: true });
  });

  it("looks in the root folder itself when a cut-short tree stopped before the root lockfile", async () => {
    const fake = fakeGitHub({
      ...standard,
      [`${API}/repos/octo/shop/git/trees/${SHA}?recursive=1`]: treeAnswer([{ path: "aaa-vendor/x.js", type: "blob" }], true),
      [`${API}/repos/octo/shop/git/trees/${SHA}`]: treeAnswer([
        { path: "aaa-vendor", type: "tree" },
        { path: "package-lock.json", type: "blob" },
      ]),
    });

    const list = await createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null);

    expect(list).toMatchObject({ lockfiles: ["package-lock.json"], truncated: true });
    expect(fake.calls.at(-1)!.url).toBe(`${API}/repos/octo/shop/git/trees/${SHA}`);
  });

  it("encodes a branch with a slash as one path segment", async () => {
    const fake = fakeGitHub({ ...standard, [`${API}/repos/octo/shop/branches/feature%2Fx`]: branchAnswer });

    const list = await createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, "feature/x", null);

    expect(list.branch).toBe("feature/x");
    expect(fake.calls[1]!.url).toBe(`${API}/repos/octo/shop/branches/feature%2Fx`);
  });

  it("sends the token when there is one, and every call names DepGuard and the API version", async () => {
    const fake = fakeGitHub(standard);

    await createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, "gho_secret");

    for (const call of fake.calls) {
      expect(call.headers.authorization).toBe("Bearer gho_secret");
      expect(call.headers["user-agent"]).toBe("DepGuard");
      expect(call.headers["x-github-api-version"]).toBe("2022-11-28");
      expect(call.headers.accept).toBe("application/vnd.github+json");
    }
  });

  it("sends no Authorization header without a token", async () => {
    const fake = fakeGitHub(standard);

    await createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null);

    expect(fake.calls.every((c) => c.headers.authorization === undefined)).toBe(true);
  });

  it("says the repo wasn't found (also what GitHub answers for a private one)", async () => {
    const fake = fakeGitHub({});
    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null))).toEqual({ kind: "repo-not-found" });
  });

  it("says the branch wasn't found", async () => {
    const fake = fakeGitHub({ [`${API}/repos/octo/shop`]: repoAnswer });
    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, "nope", null))).toEqual({ kind: "branch-not-found" });
  });

  it("reads GitHub's rate limit and when it resets", async () => {
    const fake = fakeGitHub({
      [`${API}/repos/octo/shop`]: json(403, { message: "API rate limit exceeded" }, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1767225600" }),
    });

    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null))).toEqual({
      kind: "rate-limited",
      resetAt: new Date("2026-01-01T00:00:00Z"),
    });
  });

  it("treats a 429 as the rate limit, with no reset time when GitHub gives none", async () => {
    const fake = fakeGitHub({ [`${API}/repos/octo/shop`]: json(429, {}) });
    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null))).toEqual({ kind: "rate-limited", resetAt: null });
  });

  it("says a token was refused (401)", async () => {
    const fake = fakeGitHub({ [`${API}/repos/octo/shop`]: json(401, { message: "Bad credentials" }) });
    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, "gho_old"))).toEqual({ kind: "unauthorized" });
  });

  it.each<[string, Answer]>([
    ["a server error", json(500, {})],
    ["a 403 that isn't the rate limit", json(403, { message: "Forbidden" }, { "x-ratelimit-remaining": "10" })],
    ["an unexpected shape", json(200, { nothing: true })],
    ["a network error", "network-error"],
  ])("gives 'unavailable' for %s", async (_name, answer) => {
    const fake = fakeGitHub({ [`${API}/repos/octo/shop`]: answer });
    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).findLockfiles(REPO, null, null))).toEqual({ kind: "unavailable" });
  });

  it("gives 'unavailable' when GitHub is too slow", async () => {
    const fetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof globalThis.fetch;

    expect(await problemOf(createGitHubApi({ fetch, timeoutMs: 20 }).findLockfiles(REPO, null, null))).toEqual({ kind: "unavailable" });
  });
});

describe("GitHub REST client: reading a file", () => {
  const fileUrl = `${API}/repos/octo/shop/contents/packages/web/package-lock.json?ref=${SHA}`;

  it("reads the raw file at the pinned commit", async () => {
    const fake = fakeGitHub({ [fileUrl]: new Response('{"lockfileVersion":3}', { status: 200 }) });

    const bytes = await createGitHubApi({ fetch: fake.fetch }).readFile(REPO, SHA, "packages/web/package-lock.json", null);

    expect(bytes?.toString("utf8")).toBe('{"lockfileVersion":3}');
    expect(fake.calls[0]!.url).toBe(fileUrl);
    expect(fake.calls[0]!.headers.accept).toBe("application/vnd.github.raw+json");
  });

  it("gives null for a file that isn't there", async () => {
    const fake = fakeGitHub({});
    expect(await createGitHubApi({ fetch: fake.fetch }).readFile(REPO, SHA, "package.json", null)).toBeNull();
  });

  it("stops reading a file over the limit without taking the whole body", async () => {
    const chunk = new Uint8Array(64 * 1024);
    let sent = 0;
    let cancelled = false;
    const total = 6 * 1024 * 1024;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= total) return controller.close();
        sent += chunk.length;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const fake = fakeGitHub({ [fileUrl]: () => new Response(body, { status: 200 }) });

    const problem = await problemOf(
      createGitHubApi({ fetch: fake.fetch, maxFileBytes: 5 * 1024 * 1024 }).readFile(REPO, SHA, "packages/web/package-lock.json", null),
    );

    expect(problem).toEqual({ kind: "too-large" });
    expect(cancelled).toBe(true);
    expect(sent).toBeLessThan(total);
  });

  it("maps a rate limit while reading a file", async () => {
    const fake = fakeGitHub({ [fileUrl]: json(429, {}) });
    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).readFile(REPO, SHA, "packages/web/package-lock.json", null))).toEqual({
      kind: "rate-limited",
      resetAt: null,
    });
  });
});

describe("GitHub REST client: your repos", () => {
  it("lists the connected account's public repos, most recently pushed first", async () => {
    const fake = fakeGitHub({
      [`${API}/user/repos?visibility=public&sort=pushed&per_page=100`]: json(200, [
        { full_name: "alice/shop", default_branch: "main", pushed_at: "2026-12-20T10:00:00Z", description: "A shop" },
        { full_name: "alice/blog", default_branch: "trunk", pushed_at: null, description: null },
      ]),
    });

    const repos = await createGitHubApi({ fetch: fake.fetch }).listRepos("gho_x");

    expect(repos).toEqual([
      { fullName: "alice/shop", defaultBranch: "main", pushedAt: "2026-12-20T10:00:00Z", description: "A shop" },
      { fullName: "alice/blog", defaultBranch: "trunk", pushedAt: null, description: null },
    ]);
    expect(fake.calls[0]!.headers.authorization).toBe("Bearer gho_x");
  });

  it("says when the token was refused", async () => {
    const fake = fakeGitHub({ [`${API}/user/repos?visibility=public&sort=pushed&per_page=100`]: json(401, {}) });
    expect(await problemOf(createGitHubApi({ fetch: fake.fetch }).listRepos("gho_x"))).toEqual({ kind: "unauthorized" });
  });
});
