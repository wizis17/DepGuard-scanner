import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import type { GitHubAccount, GitHubSignIn } from "./github-client.js";

const OCTO: GitHubAccount = { id: "42", name: "Octo Cat", email: "octo@example.com" };

/** A stand-in for GitHub: the authorize page carries the state, and the code always gives `account`. */
const fakeGitHub = (account: GitHubAccount | "failed"): GitHubSignIn => ({
  authorizeUrl: (state) => `https://github.test/authorize?state=${encodeURIComponent(state)}`,
  account: async () => account,
});

const cookies = (res: request.Response) => ([] as string[]).concat(res.headers["set-cookie"] ?? []);
const cookie = (res: request.Response, name: string) => cookies(res).find((c) => c.startsWith(`${name}=`));
const SESSION = "depguard_session";
const STATE = "depguard_github_state";

function appWith(account: GitHubAccount | "failed" = OCTO, loginLimit = 100) {
  const built = buildTestApp({}, { github: fakeGitHub(account), loginLimit });
  return { ...built, agent: request.agent(built.app) };
}

/** "Continue with GitHub": the start route's redirect and the state it put in the cookie (the agent keeps the cookie). */
async function start(agent: request.Agent) {
  const res = await agent.get("/api/auth/github").expect(302);
  const state = new URL(res.headers.location!).searchParams.get("state")!;
  return { res, state };
}

const callback = (agent: request.Agent, query: string) => agent.get(`/api/auth/github/callback${query}`);

describe("GitHub sign-in (tracker 13.3, D48)", () => {
  describe("when GitHub isn't set up", () => {
    it("says so, and has no GitHub routes", async () => {
      const { app } = buildTestApp();

      expect((await request(app).get("/api/auth/providers").expect(200)).body).toEqual({ github: false, githubConnect: false });
      for (const path of ["/api/auth/github", "/api/auth/github/callback?code=c&state=s"]) {
        const res = await request(app).get(path);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not found" });
      }
    });
  });

  it("says GitHub is available when it is set up", async () => {
    const { app } = appWith();
    expect((await request(app).get("/api/auth/providers").expect(200)).body).toEqual({ github: true, githubConnect: false });
  });

  it("sends the browser to GitHub with a one-time state, kept in a short-lived cookie", async () => {
    const { agent } = appWith();

    const { res, state } = await start(agent);

    expect(res.headers.location).toBe(`https://github.test/authorize?state=${encodeURIComponent(state)}`);
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 random bytes, base64url
    const set = cookie(res, STATE)!;
    expect(set).toContain(`${STATE}=${state}`);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    expect(set).toMatch(/Path=\/api\/auth\/github/);
    expect(set).toMatch(/Max-Age=600/);
  });

  it("creates the account on the first sign-in, with no password, and signs the person in", async () => {
    const { agent, options } = appWith();
    const { state } = await start(agent);

    const res = await callback(agent, `?code=c&state=${state}`);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("/projects");
    expect(cookie(res, SESSION)).toMatch(/HttpOnly/i);
    expect((await agent.get("/api/auth/me").expect(200)).body.user).toMatchObject({ name: "Octo Cat", email: "octo@example.com" });
    expect(await options.auth.users.findByEmail("octo@example.com")).toMatchObject({ passwordHash: null });
    expect(await options.auth.users.findByGitHubId("42")).toMatchObject({ email: "octo@example.com" });
  });

  it("signs a returning person into their own account, even when their GitHub email now belongs to someone else", async () => {
    const built = buildTestApp({}, { github: fakeGitHub(OCTO) });
    const first = request.agent(built.app);
    await callback(first, `?code=c&state=${(await start(first)).state}`).expect(302);
    await request(built.app).post("/api/auth/register").send({ name: "Bob", email: "bob@example.com", password: "bob-password-1" }).expect(201);

    const again = request.agent(buildTestAppSharing(built, { ...OCTO, email: "bob@example.com" }));
    const res = await callback(again, `?code=c&state=${(await start(again)).state}`);

    expect(res.headers.location).toBe("/projects");
    expect((await again.get("/api/auth/me").expect(200)).body.user).toMatchObject({ email: "octo@example.com" });
  });

  it("refuses when the GitHub email already has a password account, in any letter case, and makes no second account", async () => {
    const { app, agent, users } = appWith({ id: "99", name: "Alice", email: "Alice@Example.com" });
    await request(app).post("/api/auth/register").send({ name: "Alice", email: "alice@example.com", password: "alice-password" }).expect(201);
    const { state } = await start(agent);

    const res = await callback(agent, `?code=c&state=${state}`);

    expect(res.headers.location).toBe("/sign-in?github=existing-account");
    expect(cookie(res, SESSION)).toBeUndefined();
    expect(users.size).toBe(1);
  });

  describe("refuses a callback it didn't start (login CSRF)", () => {
    it.each([
      ["there is no state cookie", false, (state: string) => `?code=c&state=${state}`],
      ["the state doesn't match", true, () => "?code=c&state=someone-elses-state"],
      ["there is no state", true, () => "?code=c"],
      ["there is no code", true, (state: string) => `?state=${state}`],
    ])("when %s", async (_name, started, query) => {
      const { agent, users } = appWith();
      const state = started ? (await start(agent)).state : "a-state-from-elsewhere";

      const res = await callback(agent, query(state));

      expect(res.status).toBe(302);
      expect(res.headers.location).toBe("/sign-in?github=failed");
      expect(cookie(res, SESSION)).toBeUndefined();
      expect(users.size).toBe(0);
    });
  });

  it.each([
    ["the person cancels on GitHub", OCTO, (state: string) => `?error=access_denied&state=${state}`, "cancelled"],
    ["the account has no verified email", { ...OCTO, email: null }, (state: string) => `?code=c&state=${state}`, "no-email"],
    ["GitHub fails", "failed" as const, (state: string) => `?code=c&state=${state}`, "failed"],
  ])("sends the person back to sign-in when %s", async (_name, account, query, reason) => {
    const { agent, users } = appWith(account);
    const { state } = await start(agent);

    const res = await callback(agent, query(state));

    expect(res.headers.location).toBe(`/sign-in?github=${reason}`);
    expect(cookie(res, SESSION)).toBeUndefined();
    expect(users.size).toBe(0);
  });

  it("sends the person back to sign-in, and clears the state cookie, when something breaks on the server", async () => {
    const built = buildTestApp();
    const broken = {
      ...built.options.auth.users,
      findByGitHubId: async () => {
        throw new Error("database down");
      },
    };
    const agent = request.agent(buildTestApp({ auth: { ...built.options.auth, users: broken, github: fakeGitHub(OCTO) } }).app);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await callback(agent, `?code=c&state=${(await start(agent)).state}`);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("/sign-in?github=failed");
    expect(cookie(res, STATE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookie(res, SESSION)).toBeUndefined();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("clears the state cookie after the callback, whatever the outcome", async () => {
    for (const account of [OCTO, "failed" as const]) {
      const { agent } = appWith(account);
      const { state } = await start(agent);

      const res = await callback(agent, `?code=c&state=${state}`);

      expect(cookie(res, STATE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    }
  });

  describe("shares the sign-in limit with the password form (D17)", () => {
    it("blocks the password form after failed GitHub sign-ins", async () => {
      const { app, agent } = appWith("failed", 2);
      await request(app).post("/api/auth/register").send({ name: "Alice", email: "alice@example.com", password: "alice-password" }).expect(201);
      for (let i = 0; i < 2; i++) await callback(agent, `?code=c&state=${(await start(agent)).state}`).expect(302);

      const res = await request(app).post("/api/auth/login").send({ email: "alice@example.com", password: "alice-password" });

      expect(res.status).toBe(429);
    });

    it("sends GitHub sign-ins back with a message after failed password attempts", async () => {
      const { app, agent } = appWith(OCTO, 2);
      for (let i = 0; i < 2; i++) await request(app).post("/api/auth/login").send({ email: "nobody@example.com", password: "wrong-password" }).expect(401);

      const res = await callback(agent, `?code=c&state=${(await start(agent)).state}`);

      expect(res.headers.location).toBe("/sign-in?github=rate-limited");
      expect(cookie(res, SESSION)).toBeUndefined();
    });
  });
});

/** A second app over the same stores, whose GitHub gives `account`: the same person signing in again later. */
function buildTestAppSharing(built: ReturnType<typeof buildTestApp>, account: GitHubAccount) {
  return buildTestApp({ auth: { ...built.options.auth, github: fakeGitHub(account) } }).app;
}
