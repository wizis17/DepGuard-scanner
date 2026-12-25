import { randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type CookieOptions } from "express";
import { requireAuth } from "../auth/require-auth.js";
import { SESSION_COOKIE } from "../auth/session-cookie.js";
import type { SessionTokens } from "../auth/token.js";
import type { OwnershipStore } from "../ownership/ownership-store.js";
import { GitHubApiError } from "./github-api.js";
import type { GitHubOptions } from "./github-options.js";
import { answerFor, GITHUB_TEXT } from "./problem-answer.js";

const STATE_COOKIE = "depguard_github_connect";
const CALLBACK_PATH = "/api/auth/github/callback/connect";
const STATE_SECONDS = 10 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Outcome = "connected" | "cancelled" | "failed";

/** The same strings, compared in constant time. */
function sameState(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * "Connect GitHub" (tracker 13.4, D49): `api` at /api/github (status, start, disconnect, repo list)
 * and `callback` at /api/auth/github/callback/connect (registered on GitHub as the OAuth app's
 * second callback URL). Without connections and connect, every route answers 404.
 */
export function createGitHubConnectionRouters(
  { github, ownership, secureCookies }: { github: GitHubOptions; ownership: OwnershipStore; secureCookies: boolean },
  tokens: SessionTokens,
) {
  const api = Router();
  const callback = Router();
  const { connections, connect } = github;
  if (!connections || !connect) return { api, callback };

  const stateCookie: CookieOptions = { httpOnly: true, sameSite: "lax", secure: secureCookies, path: CALLBACK_PATH };
  api.use(requireAuth(tokens));

  api.get("/connection", async (_req, res) => {
    const connection = await connections.get(res.locals.userId!);
    res.json(connection ? { connected: true, login: connection.login } : { connected: false });
  });

  // A one-time state in a short-lived cookie that only the callback receives, so nobody can finish
  // a connection in someone else's browser. The project is kept only when it is the person's own.
  api.get("/connect", async (req, res) => {
    // Only from DepGuard's own pages (tracker 14.3): a link on another site could otherwise connect an
    // account without its owner asking. "none" is a typed address; old browsers don't send the header.
    const from = req.get("Sec-Fetch-Site");
    if (from !== undefined && from !== "same-origin" && from !== "none") return res.redirect(302, "/projects");
    const projectId = typeof req.query.projectId === "string" ? req.query.projectId : "";
    const mine = UUID.test(projectId) && (await ownership.isOwner("project", projectId, res.locals.userId!));
    const state = randomBytes(32).toString("base64url");
    res.cookie(STATE_COOKIE, `${state}.${mine ? projectId : ""}`, { ...stateCookie, maxAge: STATE_SECONDS * 1000 });
    res.redirect(302, connect.authorizeUrl(state));
  });

  api.delete("/connection", async (_req, res) => {
    const connection = await connections.get(res.locals.userId!);
    if (connection) {
      await connections.remove(res.locals.userId!);
      await connect.revoke(connection.token);
    }
    res.status(204).end();
  });

  api.get("/repos", async (_req, res, next) => {
    const connection = await connections.get(res.locals.userId!);
    if (!connection) return void res.status(409).json({ error: GITHUB_TEXT.connectFirst });
    try {
      res.json({ repos: await github.api.listRepos(connection.token) });
    } catch (error) {
      if (!(error instanceof GitHubApiError)) return next(error);
      if (error.problem.kind === "unauthorized") await connections.remove(res.locals.userId!);
      const { status, body } = answerFor(error.problem, { offerConnect: false });
      res.status(status).json(body);
    }
  });

  // The browser arrives here from GitHub by navigation, so every outcome is a redirect, never JSON.
  callback.get("/", async (req, res) => {
    const cookie: unknown = req.cookies?.[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, stateCookie);
    const [expected = "", cookieProject = ""] = typeof cookie === "string" ? cookie.split(".") : [];

    const session: unknown = req.cookies?.[SESSION_COOKIE];
    const userId = typeof session === "string" ? await tokens.verify(session) : null;
    if (!userId) return res.redirect(302, "/sign-in");

    // Checked again now: the session may have changed since the start.
    const projectId = UUID.test(cookieProject) && (await ownership.isOwner("project", cookieProject, userId)) ? cookieProject : "";
    const back = (outcome: Outcome) => res.redirect(302, `${projectId ? `/projects/${projectId}` : "/projects"}?github=${outcome}`);

    const { state, code, error } = req.query;
    if (typeof state !== "string" || expected === "" || !sameState(state, expected)) return back("failed");
    if (error === "access_denied") return back("cancelled");
    if (typeof code !== "string" || code === "") return back("failed");

    let replaced: string | undefined;
    try {
      const account = await connect.connect(code);
      if (account === "failed") return back("failed");
      const earlier = await connections.get(userId);
      await connections.save(userId, { githubUserId: account.id, login: account.login, token: account.token });
      if (earlier && earlier.token !== account.token) replaced = earlier.token;
      back("connected");
    } catch (err) {
      console.error("Connect GitHub:", err instanceof Error ? err.message : "unexpected error");
      return back("failed");
    }
    // Nothing uses the earlier token any more, so it shouldn't stay valid on GitHub. After the redirect:
    // the person doesn't wait for it.
    if (replaced) await connect.revoke(replaced);
  });

  return { api, callback };
}
