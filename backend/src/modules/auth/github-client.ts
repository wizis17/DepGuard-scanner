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

  async function readJson(url: string, init: RequestInit): Promise<unknown> {
    const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return response.json();
  }

  return {
    authorizeUrl(state) {
      const params = new URLSearchParams({ client_id: clientId, redirect_uri: callbackUrl, scope: SCOPE, state });
      return `${AUTHORIZE_URL}?${params}`;
    },

    async account(code) {
      try {
        const token = TokenAnswer.parse(
          await readJson(TOKEN_URL, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: callbackUrl }),
          }),
        ).access_token;
        const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "DepGuard" };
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
