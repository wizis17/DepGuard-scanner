import { describe, expect, it } from "vitest";
import { EnvSchema } from "./env-schema.js";

const base = { DATABASE_URL: "postgresql://depguard:pw@localhost:5433/depguard", JWT_SECRET: "x".repeat(48) };

describe("environment settings for GitHub sign-in (tracker 13.3, D48)", () => {
  it("treats blank GitHub settings as not set, so uncommented empty lines in .env don't stop the server", () => {
    const parsed = EnvSchema.safeParse({ ...base, GITHUB_CLIENT_ID: "", GITHUB_CLIENT_SECRET: "" });

    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ GITHUB_CLIENT_ID: undefined, GITHUB_CLIENT_SECRET: undefined });
  });

  it("asks for the id and the secret together", () => {
    const parsed = EnvSchema.safeParse({ ...base, GITHUB_CLIENT_ID: "Iv1.abc", GITHUB_CLIENT_SECRET: "" });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.message)).toContain("Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET together (or leave both out)");
  });

  it("accepts the id and secret together, with the default callback", () => {
    const parsed = EnvSchema.safeParse({ ...base, GITHUB_CLIENT_ID: "Iv1.abc", GITHUB_CLIENT_SECRET: "s3cret" });

    expect(parsed.data).toMatchObject({ GITHUB_CLIENT_ID: "Iv1.abc", GITHUB_CALLBACK_URL: "http://localhost:5173/api/auth/github/callback" });
  });

  it.each(["javascript:alert(1)", "localhost:5173/api/auth/github/callback", "ftp://example.com/callback"])(
    "refuses the callback address %j: GitHub needs an http(s) URL",
    (url) => {
      expect(EnvSchema.safeParse({ ...base, GITHUB_CALLBACK_URL: url }).success).toBe(false);
    },
  );
});
