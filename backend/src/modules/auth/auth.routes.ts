import { randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type CookieOptions, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { invalidInput } from "../../http/invalid-input.js";
import { isStorable, UNSTORABLE_TEXT } from "../../http/storable.js";
import type { GitHubSignIn } from "./github-client.js";
import { hashPassword, verifyPassword } from "./password.js";
import { requireAuth } from "./require-auth.js";
import { clearSessionCookie, setSessionCookie } from "./session-cookie.js";
import type { SessionTokens } from "./token.js";
import { EmailTakenError, type PublicUser, type UserStore } from "./user-store.js";

export interface AuthOptions {
  users: UserStore;
  tokens: SessionTokens;
  /** true in production (HTTPS): adds the Secure flag to the session cookie. */
  secureCookies: boolean;
  /** Failed sign-ins allowed per IP per 15 minutes. */
  loginLimit: number;
  /** Registrations allowed per IP per 15 minutes. */
  registerLimit: number;
  /** "Continue with GitHub" (tracker 13.3, D48); absent when the OAuth app isn't set up. */
  github?: GitHubSignIn;
  /** "Connect GitHub" for repo scans is set up (tracker 13.4, D49); the pages show its button. */
  githubConnect?: boolean;
}

/** Why a GitHub sign-in sent the person back to /sign-in (the page shows a message for each). */
type GitHubFailure = "cancelled" | "failed" | "no-email" | "existing-account" | "rate-limited";

const GITHUB_STATE_COOKIE = "depguard_github_state";
const GITHUB_STATE_SECONDS = 10 * 60;
const CALLBACK_PATH = "/github/callback";

/** The same strings, compared in constant time. */
function sameState(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));

const RegisterBody = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100, "Name is too long (100 characters max)").refine(isStorable, UNSTORABLE_TEXT),
  email,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long (128 characters max)"),
});

const LoginBody = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(128, "Password is too long (128 characters max)"),
});

const WINDOW_MS = 15 * 60 * 1000;

function limiter(limit: number, skipSuccessfulRequests: boolean) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    skipSuccessfulRequests,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in 15 minutes." },
  });
}

export function createAuthRouter({ users, tokens, secureCookies, loginLimit, registerLimit, github, githubConnect = false }: AuthOptions) {
  const router = Router();
  const signedIn = requireAuth(tokens);

  // Verified against when the email is unknown, so a sign-in takes about as long whether or
  // not the account exists (no user enumeration by timing).
  const dummyHash = hashPassword("dummy-password-for-timing");

  async function startSession(res: Response, user: PublicUser, status: number) {
    setSessionCookie(res, await tokens.sign(user.id), secureCookies);
    res.status(status).json({ user });
  }

  router.post("/register", limiter(registerLimit, false), async (req, res) => {
    const parsed = RegisterBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalidInput(res, parsed.error);

    const { name, email, password } = parsed.data;
    try {
      const user = await users.create({ name, email, passwordHash: await hashPassword(password) });
      await startSession(res, user, 201);
    } catch (err) {
      if (err instanceof EmailTakenError) {
        res.status(409).json({ error: "An account with this email already exists" });
        return;
      }
      throw err;
    }
  });

  // One limiter for both ways of signing in, so they share one budget per IP (D17, D48). A GitHub
  // sign-in that goes wrong is a redirect, so it marks itself as failed for the count; when the
  // limit is reached, the GitHub callback sends the browser back to sign-in instead of JSON.
  const signInLimiter = rateLimit({
    windowMs: WINDOW_MS,
    limit: loginLimit,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode < 400 && !res.locals.signInFailed,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res, _next, options) => {
      if (req.path === CALLBACK_PATH) return githubFailed(res, "rate-limited");
      res.status(options.statusCode).json({ error: "Too many attempts. Try again in 15 minutes." });
    },
  });

  router.post("/login", signInLimiter, async (req, res) => {
    const parsed = LoginBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalidInput(res, parsed.error);

    const { email, password } = parsed.data;
    const stored = await users.findByEmail(email);
    // An account made with GitHub has no password (D48): it is checked against the dummy hash
    // for the same timing, and refused even if that check passes.
    const ok = await verifyPassword(password, stored?.passwordHash ?? (await dummyHash));
    if (!stored || stored.passwordHash === null || !ok) {
      res.status(401).json({ error: "Incorrect email or password" });
      return;
    }
    await startSession(res, { id: stored.id, name: stored.name, email: stored.email }, 200);
  });

  router.post("/logout", signedIn, (_req, res) => {
    clearSessionCookie(res, secureCookies);
    res.status(204).end();
  });

  // Tracker 13.3 (D48): which sign-in options the pages should offer.
  router.get("/providers", (_req, res) => {
    res.json({ github: github !== undefined, githubConnect });
  });

  const stateCookie: CookieOptions = { httpOnly: true, sameSite: "lax", secure: secureCookies, path: "/api/auth/github" };

  function githubFailed(res: Response, reason: GitHubFailure) {
    res.locals.signInFailed = true;
    res.clearCookie(GITHUB_STATE_COOKIE, stateCookie);
    res.redirect(302, `/sign-in?github=${reason}`);
  }

  if (github) {
    // "Continue with GitHub": a one-time state in a short-lived cookie, checked by the callback,
    // so nobody can finish a sign-in in someone else's browser (login CSRF).
    router.get("/github", (_req, res) => {
      const state = randomBytes(32).toString("base64url");
      res.cookie(GITHUB_STATE_COOKIE, state, { ...stateCookie, maxAge: GITHUB_STATE_SECONDS * 1000 });
      res.redirect(302, github.authorizeUrl(state));
    });

    router.get(CALLBACK_PATH, signInLimiter, async (req, res) => {
      const expected: unknown = req.cookies?.[GITHUB_STATE_COOKIE];
      const { state, code, error } = req.query;
      if (typeof state !== "string" || typeof expected !== "string" || !sameState(state, expected)) return githubFailed(res, "failed");
      if (error === "access_denied") return githubFailed(res, "cancelled");
      if (typeof code !== "string" || code === "") return githubFailed(res, "failed");

      // The browser came here by navigation: anything unexpected (e.g. the database is down) still
      // ends on the sign-in page with a message, never on a raw JSON error page.
      try {
        const account = await github.account(code);
        if (account === "failed") return githubFailed(res, "failed");

        // A known GitHub account signs in whatever its email is now; a new one needs a verified email
        // that no account uses yet. An existing password account is never linked (approach B).
        let user = await users.findByGitHubId(account.id);
        if (!user) {
          if (account.email === null) return githubFailed(res, "no-email");
          const email = account.email.trim().toLowerCase();
          if (await users.findByEmail(email)) return githubFailed(res, "existing-account");
          try {
            user = await users.create({ name: account.name.trim().slice(0, 100), email, passwordHash: null, githubId: account.id });
          } catch (err) {
            if (err instanceof EmailTakenError) return githubFailed(res, "existing-account");
            throw err;
          }
        }
        const token = await tokens.sign(user.id);
        res.clearCookie(GITHUB_STATE_COOKIE, stateCookie);
        setSessionCookie(res, token, secureCookies);
        res.redirect(302, "/projects");
      } catch (err) {
        console.error("GitHub sign-in:", err);
        githubFailed(res, "failed");
      }
    });
  }

  router.get("/me", signedIn, async (_req, res) => {
    const user = await users.findById(res.locals.userId!);
    if (!user) {
      // Valid token but the account is gone: end the session.
      clearSessionCookie(res, secureCookies);
      res.status(401).json({ error: "Sign in required" });
      return;
    }
    res.json({ user });
  });

  return router;
}
