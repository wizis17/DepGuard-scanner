import { z } from "zod";
import { readTokenKey } from "../modules/github/secret-box.js";

/** An empty value (`NAME=` in .env) counts as not set. */
const blankIsUnset = (value: unknown) => (value === "" ? undefined : value);

/**
 * The environment the server needs, checked once at startup (env.ts) so a missing DATABASE_URL
 * fails loudly instead of surfacing later as a confusing connection error. Kept apart from env.ts
 * so tests can check the rules without reading or exiting on the real environment.
 */
export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    CORS_ORIGIN: z.string().default("http://localhost:5173"),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "DATABASE_URL must be a postgresql:// connection string"),
    // Signs session tokens. Anyone who knows it can sign in as any user, so it must be long,
    // random, and different in every environment. Generate one with:
    //   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
    JWT_SECRET: z
      .string()
      .min(32, "JWT_SECRET must be at least 32 characters (see backend/.env.example)")
      .refine((v) => !v.startsWith("replace-me"), "JWT_SECRET is still the example value; generate your own"),
    // "Continue with GitHub" (tracker 13.3, D48): the OAuth app registered on GitHub. Leave both out
    // (or empty) to run without it; the sign-in pages then hide the button.
    GITHUB_CLIENT_ID: z.preprocess(blankIsUnset, z.string().optional()),
    GITHUB_CLIENT_SECRET: z.preprocess(blankIsUnset, z.string().optional()),
    // Through Vite's /api proxy in development, so the session cookie is set on the app's origin.
    GITHUB_CALLBACK_URL: z.preprocess(
      blankIsUnset,
      z
        .url({ protocol: /^https?$/, error: "GITHUB_CALLBACK_URL must be an http:// or https:// address" })
        .default("http://localhost:5173/api/auth/github/callback"),
    ),
    // "Connect GitHub" (tracker 13.4, D49): encrypts the stored GitHub tokens. Connecting is offered
    // only when this and the OAuth app above are both set; pasting a public repo link works without.
    GITHUB_TOKEN_KEY: z.preprocess(
      blankIsUnset,
      z
        .string()
        .refine((v) => readTokenKey(v) !== null, "GITHUB_TOKEN_KEY must be 32 random bytes in base64 (see backend/.env.example)")
        .optional(),
    ),
  })
  .refine((e) => (e.GITHUB_CLIENT_ID === undefined) === (e.GITHUB_CLIENT_SECRET === undefined), {
    message: "Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET together (or leave both out)",
    path: ["GITHUB_CLIENT_SECRET"],
  });
