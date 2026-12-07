import type { CookieOptions, Response } from "express";
import { SESSION_LIFETIME_SECONDS } from "./token.js";

export const SESSION_COOKIE = "depguard_session";

// httpOnly: page JavaScript cannot read the token (limits XSS damage).
// sameSite lax: the browser does not send it on cross-site POSTs (CSRF protection).
// secure: HTTPS only, switched on in production.
function baseOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, sameSite: "lax", secure, path: "/" };
}

export function setSessionCookie(res: Response, token: string, secure: boolean) {
  res.cookie(SESSION_COOKIE, token, { ...baseOptions(secure), maxAge: SESSION_LIFETIME_SECONDS * 1000 });
}

export function clearSessionCookie(res: Response, secure: boolean) {
  res.clearCookie(SESSION_COOKIE, baseOptions(secure));
}
