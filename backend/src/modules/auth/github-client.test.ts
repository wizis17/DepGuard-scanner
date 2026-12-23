import { describe, expect, it } from "vitest";
import { createGitHubClient, createGitHubConnect } from "./github-client.js";

const CALLBACK = "http://localhost:5173/api/auth/github/callback";
const SECRET = "client-secret-value";

type Call = { url: string; method: string; headers: Record<string, string>; body: string | null };

/** A fake GitHub: answers by URL, and records each call. `answers` may replace any of the three. */
function fakeGitHub(answers: { token?: () => Response; user?: () => Response; emails?: () => Response } = {}) {
  const calls: Call[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", headers: Object.fromEntries(new Headers(init?.headers).entries()), body: (init?.body as string) ?? null });
    if (url === "https://github.com/login/oauth/access_token") return answers.token?.() ?? json(200, { access_token: "tok", token_type: "bearer", scope: "read:user,user:email" });
    if (url === "https://api.github.com/user") return answers.user?.() ?? json(200, { id: 42, login: "octo", name: "Octo Cat" });
    if (url === "https://api.github.com/user/emails") {
      return answers.emails?.() ?? json(200, [{ email: "Octo@Example.com", primary: true, verified: true }]);
    }
    return json(404, {});
  }) as typeof globalThis.fetch;
  return { calls, fetch, json };
}

const clientWith = (fake: ReturnType<typeof fakeGitHub>) => createGitHubClient({ clientId: "client-id", clientSecret: SECRET, callbackUrl: CALLBACK, fetch: fake.fetch });

describe("GitHub client (tracker 13.3, D48)", () => {
  it("sends the browser to GitHub's authorize page with the app, callback, scopes and state", () => {
    const url = new URL(clientWith(fakeGitHub()).authorizeUrl("s1"));

    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({ client_id: "client-id", redirect_uri: CALLBACK, scope: "read:user user:email", state: "s1" });
  });

  it("exchanges the code, then reads the account and its verified primary email", async () => {
    const fake = fakeGitHub();

    expect(await clientWith(fake).account("code-1")).toEqual({ id: "42", name: "Octo Cat", email: "octo@example.com" });

    const [token, user, emails] = fake.calls;
    expect(token).toMatchObject({ url: "https://github.com/login/oauth/access_token", method: "POST" });
    expect(token!.headers.accept).toBe("application/json");
    expect(JSON.parse(token!.body!)).toEqual({ client_id: "client-id", client_secret: SECRET, code: "code-1", redirect_uri: CALLBACK });
    for (const call of [user!, emails!]) {
      expect(call.headers.authorization).toBe("Bearer tok");
      expect(call.headers["user-agent"]).toBe("DepGuard");
      expect(call.headers.accept).toBe("application/vnd.github+json");
    }
  });

  it("uses the login when the account has no name", async () => {
    const fake = fakeGitHub({ user: () => fake.json(200, { id: 7, login: "octo", name: null }) });

    expect(await clientWith(fake).account("c")).toEqual({ id: "7", name: "octo", email: "octo@example.com" });
  });

  it("gives no email when the primary email isn't verified, even if another one is", async () => {
    const fake = fakeGitHub({
      emails: () =>
        fake.json(200, [
          { email: "primary@example.com", primary: true, verified: false },
          { email: "other@example.com", primary: false, verified: true },
        ]),
    });

    expect(await clientWith(fake).account("c")).toMatchObject({ email: null });
  });

  it.each([
    ["GitHub refuses the code", { token: () => new Response(JSON.stringify({ error: "bad_verification_code" }), { status: 200 }) }, 1],
    ["the token call fails", { token: () => new Response("oops", { status: 500 }) }, 1],
    ["GitHub refuses the token", { user: () => new Response("{}", { status: 401 }) }, 2],
    ["the emails call fails", { emails: () => new Response("[]", { status: 403 }) }, 3],
  ])("fails when %s, and stops there", async (_name, answers, callsMade) => {
    const fake = fakeGitHub(answers);

    expect(await clientWith(fake).account("c")).toBe("failed");
    expect(fake.calls).toHaveLength(callsMade);
  });

  it("gives up on a GitHub call that takes too long", { timeout: 2000 }, async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const client = createGitHubClient({
      clientId: "client-id",
      clientSecret: SECRET,
      callbackUrl: CALLBACK,
      timeoutMs: 20,
      // Answers only by failing when the call is aborted, like a GitHub that never replies.
      fetch: ((_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          signals.push(init?.signal);
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })) as typeof fetch,
    });

    expect(await client.account("c")).toBe("failed");
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("fails when the network does", async () => {
    const client = createGitHubClient({
      clientId: "client-id",
      clientSecret: SECRET,
      callbackUrl: CALLBACK,
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });

    expect(await client.account("c")).toBe("failed");
  });

  it("never hands back the token or the client secret", async () => {
    const result = JSON.stringify(await clientWith(fakeGitHub()).account("c"));

    expect(result).not.toContain("tok");
    expect(result).not.toContain(SECRET);
  });
});

describe("GitHub connect client (tracker 13.4, D49)", () => {
  const connectWith = (fake: ReturnType<typeof fakeGitHub>) =>
    createGitHubConnect({ clientId: "client-id", clientSecret: SECRET, callbackUrl: CALLBACK, fetch: fake.fetch });

  it("asks for no scope and returns to the connect callback", () => {
    const url = new URL(connectWith(fakeGitHub()).authorizeUrl("s2"));

    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({ client_id: "client-id", redirect_uri: `${CALLBACK}/connect`, state: "s2" });
  });

  it("exchanges the code with the connect callback and reads the account", async () => {
    const fake = fakeGitHub();

    expect(await connectWith(fake).connect("code-2")).toEqual({ id: "42", login: "octo", token: "tok" });

    expect(JSON.parse(fake.calls[0]!.body!)).toEqual({ client_id: "client-id", client_secret: SECRET, code: "code-2", redirect_uri: `${CALLBACK}/connect` });
    expect(fake.calls[1]).toMatchObject({ url: "https://api.github.com/user" });
    expect(fake.calls[1]!.headers.authorization).toBe("Bearer tok");
    expect(fake.calls).toHaveLength(2); // no email read: connecting isn't signing in
  });

  it.each([
    ["the code is refused", { token: () => new Response(JSON.stringify({ error: "bad_verification_code" }), { status: 200 }) }],
    ["the account can't be read", { user: () => new Response("{}", { status: 500 }) }],
  ])("gives 'failed' when %s", async (_name, answers) => {
    expect(await connectWith(fakeGitHub(answers)).connect("c")).toBe("failed");
  });

  it("revokes a token with the app's credentials", async () => {
    const fake = fakeGitHub();

    await connectWith(fake).revoke("gho_old");

    const call = fake.calls[0]!;
    expect(call).toMatchObject({ url: "https://api.github.com/applications/client-id/token", method: "DELETE" });
    expect(call.headers.authorization).toBe(`Basic ${Buffer.from(`client-id:${SECRET}`).toString("base64")}`);
    expect(JSON.parse(call.body!)).toEqual({ access_token: "gho_old" });
  });

  it("never throws when revoking fails", async () => {
    const fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof globalThis.fetch;

    await expect(createGitHubConnect({ clientId: "i", clientSecret: "s", callbackUrl: CALLBACK, fetch }).revoke("t")).resolves.toBeUndefined();
  });
});
