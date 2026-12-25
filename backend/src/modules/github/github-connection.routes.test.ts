import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { GitHubConnect } from "../auth/github-client.js";
import { buildTestApp } from "../../test/build-app.js";
import { createMemoryConnectionStore } from "../../test/memory-connection-store.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";
import { GitHubApiError, type GitHubApi } from "./github-api.js";

const CALLBACK = "/api/auth/github/callback/connect";
const ACCOUNT = { id: "42", login: "alice", token: "gho_secret_token" };

function stubConnect(result: Awaited<ReturnType<GitHubConnect["connect"]>> = ACCOUNT) {
  return {
    authorizeUrl: vi.fn((state: string) => `https://github.com/login/oauth/authorize?state=${state}`),
    connect: vi.fn(async () => result),
    revoke: vi.fn(async () => {}),
  } satisfies GitHubConnect;
}

function stubApi(listRepos: GitHubApi["listRepos"] = async () => [{ fullName: "alice/shop", defaultBranch: "main", pushedAt: null, description: null }]) {
  const offline = async (): Promise<never> => {
    throw new Error("not used");
  };
  return { findLockfiles: offline, readFile: offline, listRepos: vi.fn(listRepos) } satisfies GitHubApi;
}

/** Alice and Bob on an app with connecting set up; Alice has a project. */
async function setUp(connect = stubConnect(), api = stubApi()) {
  const connections = createMemoryConnectionStore();
  const built = await aliceAndBob({ connections, connect, githubApi: api });
  const project = await createProject(built.alice);
  const aliceId = (await built.alice.get("/api/auth/me")).body.user.id as string;
  return { ...built, connections, connect, api, project, aliceId };
}

/** Starts connecting; gives the state GitHub would send back. */
async function start(agent: request.Agent, projectId: string) {
  const res = await agent.get(`/api/github/connect?projectId=${projectId}`).expect(302);
  return { res, state: new URL(res.headers.location!).searchParams.get("state")! };
}

const cookieOf = (res: request.Response) => ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith("depguard_github_connect="));

describe("Connect GitHub when it isn't set up (tracker 13.4, D49)", () => {
  it("hides every connect route and says so on /providers", async () => {
    const { app } = buildTestApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/register").send({ name: "A", email: "a@example.com", password: "a-password" }).expect(201);

    expect((await agent.get("/api/auth/providers").expect(200)).body).toEqual({ github: false, githubConnect: false });
    for (const [method, path] of [
      ["get", "/api/github/connection"],
      ["get", "/api/github/connect"],
      ["get", "/api/github/repos"],
      ["delete", "/api/github/connection"],
      ["get", `${CALLBACK}?code=c&state=s`],
    ] as const) {
      const res = await agent[method](path);
      expect([path, res.status, res.body]).toEqual([path, 404, { error: "Not found" }]);
    }
  });
});

describe("Connect GitHub (tracker 13.4, D49)", () => {
  it("says it is offered on /providers", async () => {
    const { alice } = await setUp();
    expect((await alice.get("/api/auth/providers").expect(200)).body).toEqual({ github: false, githubConnect: true });
  });

  it("says whether the account is connected, and never shows the token", async () => {
    const { alice, connections, aliceId } = await setUp();

    expect((await alice.get("/api/github/connection").expect(200)).body).toEqual({ connected: false });
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: ACCOUNT.token });
    const res = await alice.get("/api/github/connection").expect(200);

    expect(res.body).toEqual({ connected: true, login: "alice" });
    expect(res.text).not.toContain(ACCOUNT.token);
  });

  it("sends the browser to GitHub with a one-time state in a short-lived cookie for the callback only", async () => {
    const { alice, project, connect } = await setUp();

    const { res, state } = await start(alice, project.id);

    expect(res.headers.location).toBe(`https://github.com/login/oauth/authorize?state=${state}`);
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(connect.authorizeUrl).toHaveBeenCalledWith(state);
    const cookie = cookieOf(res)!;
    expect(cookie).toContain(`depguard_github_connect=${state}.${project.id}`);
    expect(cookie).toContain(`Path=${CALLBACK}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Max-Age=600");
  });

  it.each([
    ["someone else's project", "bob"],
    ["a project id that isn't one", "not-a-uuid"],
  ])("keeps no project in the cookie for %s", async (_name, which) => {
    const { alice, bob } = await setUp();
    const projectId = which === "bob" ? (await createProject(bob)).id : which;

    const { res, state } = await start(alice, projectId);

    expect(cookieOf(res)).toContain(`depguard_github_connect=${state}.;`);
  });

  it("needs a session to start", async () => {
    const { app } = await setUp();
    expect((await request(app).get("/api/github/connect").expect(401)).body).toEqual({ error: "Sign in required" });
  });

  it("saves the connection and goes back to the project", async () => {
    const { alice, project, connect, connections, aliceId } = await setUp();
    const { state } = await start(alice, project.id);

    const res = await alice.get(`${CALLBACK}?code=code-1&state=${state}`).expect(302);

    expect(res.headers.location).toBe(`/projects/${project.id}?github=connected`);
    expect(res.headers.location).not.toContain(ACCOUNT.token);
    expect(connect.connect).toHaveBeenCalledWith("code-1");
    expect(await connections.get(aliceId)).toEqual({ githubUserId: "42", login: "alice", token: ACCOUNT.token });
    expect(cookieOf(res)).toMatch(/^depguard_github_connect=;/);
  });

  it("goes to the projects list when the cookie names no project", async () => {
    const { alice } = await setUp();
    const { state } = await start(alice, "not-a-uuid");

    const res = await alice.get(`${CALLBACK}?code=c&state=${state}`).expect(302);

    expect(res.headers.location).toBe("/projects?github=connected");
  });

  it("says when the person cancelled on GitHub", async () => {
    const { alice, project, connections, aliceId } = await setUp();
    const { state } = await start(alice, project.id);

    const res = await alice.get(`${CALLBACK}?error=access_denied&state=${state}`).expect(302);

    expect(res.headers.location).toBe(`/projects/${project.id}?github=cancelled`);
    expect(await connections.get(aliceId)).toBeNull();
  });

  it("says when GitHub didn't give an account", async () => {
    const { alice, project, connections, aliceId } = await setUp(stubConnect("failed"));
    const { state } = await start(alice, project.id);

    const res = await alice.get(`${CALLBACK}?code=c&state=${state}`).expect(302);

    expect(res.headers.location).toBe(`/projects/${project.id}?github=failed`);
    expect(await connections.get(aliceId)).toBeNull();
  });

  it("sends a callback with no session to sign in, and saves nothing", async () => {
    const { app, connect, connections } = await setUp();

    const res = await request(app).get(`${CALLBACK}?code=c&state=s`).expect(302);

    expect(res.headers.location).toBe("/sign-in");
    expect(connect.connect).not.toHaveBeenCalled();
    expect(connections.rows.size).toBe(0);
  });

  it("refuses a callback this browser didn't start (no state cookie), and saves nothing", async () => {
    const { bob, connect, connections } = await setUp();

    const res = await bob.get(`${CALLBACK}?code=c&state=forged`).expect(302);

    expect(res.headers.location).toBe("/projects?github=failed");
    expect(connect.connect).not.toHaveBeenCalled();
    expect(connections.rows.size).toBe(0);
  });

  it("refuses a callback with a different state, and saves nothing", async () => {
    const { alice, project, connect, connections } = await setUp();
    await start(alice, project.id);

    const res = await alice.get(`${CALLBACK}?code=c&state=forged`).expect(302);

    expect(res.headers.location).toBe(`/projects/${project.id}?github=failed`);
    expect(connect.connect).not.toHaveBeenCalled();
    expect(connections.rows.size).toBe(0);
  });

  it("refuses a callback with no state at all", async () => {
    const { alice, project, connect } = await setUp();
    await start(alice, project.id);

    await alice.get(`${CALLBACK}?code=c`).expect(302);

    expect(connect.connect).not.toHaveBeenCalled();
  });

  it("ends on the project page, not an error page, when saving fails", async () => {
    const { alice, project, connections } = await setUp();
    connections.save = async () => {
      throw new Error("database down");
    };
    const { state } = await start(alice, project.id);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await alice.get(`${CALLBACK}?code=c&state=${state}`).expect(302);

    expect(res.headers.location).toBe(`/projects/${project.id}?github=failed`);
    quiet.mockRestore();
  });

  it("asks GitHub to cancel the token a new connection replaces, once the new one is saved", async () => {
    const { alice, project, connect, connections, aliceId } = await setUp();
    await connections.save(aliceId, { githubUserId: "7", login: "old-alice", token: "gho_old" });
    let savedWhenRevoked: string | undefined;
    connect.revoke.mockImplementation(async () => void (savedWhenRevoked = (await connections.get(aliceId))?.token));
    const { state } = await start(alice, project.id);

    const res = await alice.get(`${CALLBACK}?code=code-1&state=${state}`).expect(302);

    expect(res.headers.location).toBe(`/projects/${project.id}?github=connected`);
    expect(connect.revoke.mock.calls).toEqual([["gho_old"]]);
    expect(savedWhenRevoked).toBe(ACCOUNT.token);
  });

  it("cancels nothing on a first connection, when GitHub gives the same token again, or when connecting fails", async () => {
    const first = await setUp();
    const one = await start(first.alice, first.project.id);
    await first.alice.get(`${CALLBACK}?code=code-1&state=${one.state}`).expect(302);
    const again = await start(first.alice, first.project.id); // the stub gives the same token
    await first.alice.get(`${CALLBACK}?code=code-2&state=${again.state}`).expect(302);
    expect(first.connect.revoke).not.toHaveBeenCalled();

    const failing = await setUp(stubConnect("failed"));
    await failing.connections.save(failing.aliceId, { githubUserId: "42", login: "alice", token: "gho_old" });
    const { state } = await start(failing.alice, failing.project.id);
    await failing.alice.get(`${CALLBACK}?code=code-1&state=${state}`).expect(302);
    expect(failing.connect.revoke).not.toHaveBeenCalled();
    expect((await failing.connections.get(failing.aliceId))?.token).toBe("gho_old");
  });

  it("disconnects: forgets the token on DepGuard and asks GitHub to revoke it", async () => {
    const { alice, connect, connections, aliceId } = await setUp();
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: ACCOUNT.token });

    await alice.delete("/api/github/connection").expect(204);
    await alice.delete("/api/github/connection").expect(204);

    expect(await connections.get(aliceId)).toBeNull();
    expect(connect.revoke).toHaveBeenCalledTimes(1);
    expect(connect.revoke).toHaveBeenCalledWith(ACCOUNT.token);
  });
});

describe("GET /api/github/repos (tracker 13.4, D49)", () => {
  it("asks the person to connect first", async () => {
    const { alice } = await setUp();
    expect((await alice.get("/api/github/repos").expect(409)).body).toEqual({ error: "Connect GitHub first" });
  });

  it("lists the connected account's public repos with its own token", async () => {
    const { alice, api, connections, aliceId } = await setUp();
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: ACCOUNT.token });

    const res = await alice.get("/api/github/repos").expect(200);

    expect(res.body).toEqual({ repos: [{ fullName: "alice/shop", defaultBranch: "main", pushedAt: null, description: null }] });
    expect(api.listRepos).toHaveBeenCalledWith(ACCOUNT.token);
  });

  it("forgets a token GitHub no longer accepts", async () => {
    const api = stubApi(async () => {
      throw new GitHubApiError({ kind: "unauthorized" });
    });
    const { alice, connections, aliceId } = await setUp(stubConnect(), api);
    await connections.save(aliceId, { githubUserId: "42", login: "alice", token: ACCOUNT.token });

    const res = await alice.get("/api/github/repos").expect(409);

    expect(res.body).toEqual({ error: "Your GitHub connection has expired. Connect again." });
    expect(await connections.get(aliceId)).toBeNull();
  });

  it("needs a session", async () => {
    const { app } = await setUp();
    await request(app).get("/api/github/repos").expect(401);
  });
});
