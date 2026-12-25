import { z } from "zod";

/** What DepGuard keeps from a GitHub account (tracker 13.3, D48). */
export interface GitHubAccount {
  /** GitHub's numeric account id, as text. */
  id: string;
  name: string;
  /** The primary email, only when GitHub has verified it; lower case. */
  email: string | null;
}

/** The two steps of "Continue with GitHub" that talk to GitHub. */
export interface GitHubSignIn {
  /** The GitHub page to send the browser to. */
  authorizeUrl(state: string): string;
  /** Exchanges the callback's code and reads the account; "failed" on any GitHub or network error. */
  account(code: string): Promise<GitHubAccount | "failed">;
}

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const API = "https://api.github.com";
/** Read the account and its email addresses; nothing else (no repositories). */
const SCOPE = "read:user user:email";

const TokenAnswer = z.object({ access_token: z.string().min(1) });
const UserAnswer = z.object({ id: z.number().int(), login: z.string(), name: z.string().nullish() });
const EmailsAnswer = z.array(z.object({ email: z.string(), primary: z.boolean(), verified: z.boolean() }));

/** One OAuth app's side of the code exchange, shared by sign-in and connect. */
function oauthCalls(fetchImpl: typeof fetch, timeoutMs: number, clientId: string, clientSecret: string) {
  async function readJson(url: string, init: RequestInit): Promise<unknown> {
    // No redirects (tracker 14.3): these calls carry the app's secret or a token, and GitHub doesn't redirect them.
    const response = await fetchImpl(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return response.json();
  }
  return {
    readJson,
    /** The callback's code for an access token; throws on any failure. */
    async exchange(code: string, redirectUri: string): Promise<string> {
      return TokenAnswer.parse(
        await readJson(TOKEN_URL, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
        }),
      ).access_token;
    },
    apiHeaders: (token: string) => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "DepGuard" }),
  };
}

/**
 * GitHub's OAuth web flow. The access token is used for two reads and then dropped: it is never
 * stored, logged or returned. Any failure (an error answer, an unexpected shape, the network)
 * gives "failed", and the sign-in stops there.
 */
export function createGitHubClient(options: {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  fetch?: typeof fetch;
  /** Each GitHub call gives up after this long, so a slow GitHub can't leave the tab hanging. */
  timeoutMs?: number;
}): GitHubSignIn {
  const { clientId, clientSecret, callbackUrl, fetch: fetchImpl = fetch, timeoutMs = 10_000 } = options;
  const { readJson, exchange, apiHeaders } = oauthCalls(fetchImpl, timeoutMs, clientId, clientSecret);

  return {
    authorizeUrl(state) {
      const params = new URLSearchParams({ client_id: clientId, redirect_uri: callbackUrl, scope: SCOPE, state });
      return `${AUTHORIZE_URL}?${params}`;
    },

    async account(code) {
      try {
        const headers = apiHeaders(await exchange(code, callbackUrl));
        const user = UserAnswer.parse(await readJson(`${API}/user`, { headers }));
        const emails = EmailsAnswer.parse(await readJson(`${API}/user/emails`, { headers }));
        const primary = emails.find((e) => e.primary && e.verified);
        return { id: String(user.id), name: user.name?.trim() || user.login, email: primary ? primary.email.trim().toLowerCase() : null };
      } catch {
        return "failed";
      }
    },
  };
}

/** "Connect GitHub" (tracker 13.4, D49): read-only access to public repos, never a way to sign in. */
export interface GitHubConnect {
  /** GitHub's authorize page, with no scope: read-only access to public information. */
  authorizeUrl(state: string): string;
  /** Exchanges the callback's code and reads who connected; "failed" on any GitHub or network error. */
  connect(code: string): Promise<{ id: string; login: string; token: string } | "failed">;
  /** Best effort: asks GitHub to forget the token, so it also leaves the person's GitHub settings. Never throws. */
  revoke(token: string): Promise<void>;
}

/**
 * The same OAuth app as sign-in, returning to `<callback>/connect`. That address must be registered on
 * GitHub as a second callback URL: apps made since 3 Aug 2026 need an exact match, and without it
 * GitHub shows "Invalid Redirect URI" (backend/.env.example).
 */
export function createGitHubConnect(options: {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): GitHubConnect {
  const { clientId, clientSecret, fetch: fetchImpl = fetch, timeoutMs = 10_000 } = options;
  const redirectUri = `${options.callbackUrl.replace(/\/+$/, "")}/connect`;
  const { readJson, exchange, apiHeaders } = oauthCalls(fetchImpl, timeoutMs, clientId, clientSecret);

  return {
    authorizeUrl(state) {
      return `${AUTHORIZE_URL}?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state })}`;
    },

    async connect(code) {
      try {
        const token = await exchange(code, redirectUri);
        const user = UserAnswer.parse(await readJson(`${API}/user`, { headers: apiHeaders(token) }));
        return { id: String(user.id), login: user.login, token };
      } catch {
        return "failed";
      }
    },

    async revoke(token) {
      try {
        await fetchImpl(`${API}/applications/${encodeURIComponent(clientId)}/token`, {
          method: "DELETE",
          headers: {
            Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "User-Agent": "DepGuard",
          },
          body: JSON.stringify({ access_token: token }),
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        // The token is deleted on DepGuard's side either way.
      }
    },
  };
}
