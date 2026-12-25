import request from "supertest";
import { describe, expect, it } from "vitest";
import { createGitHubClient, createGitHubConnect } from "../../modules/auth/github-client.js";
import { createGitHubApi } from "../../modules/github/github-api.js";
import { likeFetch, redirectTo } from "../like-fetch.js";
import { createMemoryConnectionStore } from "../memory-connection-store.js";
import { aliceAndBob } from "../signed-in-users.js";

const API = "https://api.github.com";
const SHA = "c".repeat(40);
const TOKEN = "gho_alice";
const LOCKFILE = "package-lock.json";

describe("GitHub's redirects never lead DepGuard to another host (tracker 14.3)", () => {
  it("follows a renamed repo, which GitHub answers with a redirect inside its own API", async () => {
    const github = likeFetch((url) => {
      if (url === `${API}/repos/octo/old/contents/${LOCKFILE}?ref=${SHA}`) return redirectTo(`${API}/repositories/99/contents/${LOCKFILE}?ref=${SHA}`);
      if (url === `${API}/repositories/99/contents/${LOCKFILE}?ref=${SHA}`) return new Response("{}");
      return new Response(null, { status: 404 });
    });
    const file = await createGitHubApi({ fetch: github.fetch }).readFile({ owner: "octo", name: "old" }, SHA, LOCKFILE, TOKEN);

    expect(file?.toString()).toBe("{}");
    expect(github.asked.map((a) => a.authorization)).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);
  });

  it.each([
    ["another website", "https://evil.example/steal"],
    ["this computer", "http://127.0.0.1:5433/"],
    ["GitHub without encryption", "http://api.github.com/repositories/99"],
    ["a name that only starts like GitHub's", "https://api.github.com.evil.example/"],
    ["an address that isn't one", "https://"],
  ])("doesn't follow a redirect to %s", async (_what, location) => {
    const github = likeFetch((url) => (url.startsWith(`${API}/repos/`) ? redirectTo(location) : new Response("{}")));
    const read = createGitHubApi({ fetch: github.fetch }).readFile({ owner: "octo", name: "shop" }, SHA, LOCKFILE, TOKEN);

    await expect(read).rejects.toMatchObject({ problem: { kind: "unavailable" } });
    expect(github.asked.map((a) => new URL(a.url).origin)).toEqual([API]);
  });

  it("gives up on redirects that go round in circles", async () => {
    const github = likeFetch((url) => redirectTo(url));
    await expect(createGitHubApi({ fetch: github.fetch }).listRepos(TOKEN)).rejects.toMatchObject({ problem: { kind: "unavailable" } });
    expect(github.asked.length).toBeLessThanOrEqual(5);
  });

  const app = { clientId: "id", clientSecret: "the-client-secret", callbackUrl: "http://localhost:5173/api/auth/github/callback" };
  it.each([
    ["signing in", (fetch: typeof globalThis.fetch) => createGitHubClient({ ...app, fetch }).account("code")],
    ["connecting", (fetch: typeof globalThis.fetch) => createGitHubConnect({ ...app, fetch }).connect("code")],
  ])("never sends the app's secret on to a redirect when %s", async (_what, run) => {
    const github = likeFetch((url) => (url.startsWith("https://github.com/") ? redirectTo("https://evil.example/", 307) : Response.json({})));
    expect(await run(github.fetch)).toBe("failed");
    expect(github.asked.map((a) => new URL(a.url).host)).toEqual(["github.com"]);
  });

  it("never sends a token on to a redirect when disconnecting", async () => {
    const github = likeFetch((url) => (url.startsWith(API) ? redirectTo("https://evil.example/", 307) : new Response(null, { status: 204 })));
    await createGitHubConnect({ ...app, fetch: github.fetch }).revoke(TOKEN);
    expect(github.asked.map((a) => new URL(a.url).host)).toEqual(["api.github.com"]);
  });
});

describe("only DepGuard's own pages can start Connect GitHub (tracker 14.3)", () => {
  const signedIn = async () => {
    const unused = async (): Promise<never> => {
      throw new Error("not used");
    };
    const connect = { authorizeUrl: () => "https://github.com/login/oauth/authorize", connect: unused, revoke: async () => {} };
    return (await aliceAndBob({ connections: createMemoryConnectionStore(), connect })).alice;
  };
  const start = (alice: request.Agent, site?: string) => {
    const req = alice.get("/api/github/connect");
    return site ? req.set("Sec-Fetch-Site", site) : req;
  };

  it.each(["cross-site", "same-site"])("sends a start from another site (%s) to the projects page, with nothing begun", async (site) => {
    const res = await start(await signedIn(), site).expect(302);
    expect(res.headers.location).toBe("/projects");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it.each(["same-origin", "none", undefined])("starts from DepGuard's page, a typed address or an old browser (%s)", async (site) => {
    const res = await start(await signedIn(), site).expect(302);
    expect(res.headers.location).toMatch(/^https:\/\/github\.com\//);
  });
});
