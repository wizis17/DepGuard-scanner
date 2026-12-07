import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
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
}

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));

const RegisterBody = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100, "Name is too long (100 characters max)"),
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

/** Sends 400 in the guide §15 format, with the first problem for each invalid field. */
function invalidInput(res: Response, error: z.ZodError) {
  const details: { field: string; message: string }[] = [];
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "body");
    if (!details.some((d) => d.field === field)) details.push({ field, message: issue.message });
  }
  res.status(400).json({ error: "Invalid input", details });
}

export function createAuthRouter({ users, tokens, secureCookies, loginLimit, registerLimit }: AuthOptions) {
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

  router.post("/login", limiter(loginLimit, true), async (req, res) => {
    const parsed = LoginBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalidInput(res, parsed.error);

    const { email, password } = parsed.data;
    const stored = await users.findByEmail(email);
    const ok = await verifyPassword(password, stored?.passwordHash ?? (await dummyHash));
    if (!stored || !ok) {
      res.status(401).json({ error: "Incorrect email or password" });
      return;
    }
    await startSession(res, { id: stored.id, name: stored.name, email: stored.email }, 200);
  });

  router.post("/logout", signedIn, (_req, res) => {
    clearSessionCookie(res, secureCookies);
    res.status(204).end();
  });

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
