import type { RequestHandler } from "express";
import { SESSION_COOKIE } from "./session-cookie.js";
import type { SessionTokens } from "./token.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      /** Set by requireAuth: the signed-in user's id. */
      userId?: string;
    }
  }
}

/** Lets the request through only with a valid session cookie; sets res.locals.userId. */
export function requireAuth(tokens: SessionTokens): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const userId = typeof token === "string" ? await tokens.verify(token) : null;
    if (!userId) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }
    res.locals.userId = userId;
    next();
  };
}
