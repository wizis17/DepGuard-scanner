import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { createSessionTokens } from "./token.js";

const secret = "test-secret-that-is-at-least-32-characters-long";

describe("session tokens (JWT, HS256)", () => {
  it("round-trips the user id", async () => {
    const tokens = createSessionTokens(secret);
    const token = await tokens.sign("user-123");
    expect(await tokens.verify(token)).toBe("user-123");
  });

  it("rejects a token signed with another secret", async () => {
    const other = createSessionTokens("another-secret-that-is-at-least-32-chars!");
    const token = await other.sign("user-123");
    expect(await createSessionTokens(secret).verify(token)).toBeNull();
  });

  it("rejects a tampered token", async () => {
    const tokens = createSessionTokens(secret);
    const token = await tokens.sign("user-123");
    const [header, , signature] = token.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ sub: "admin" })).toString("base64url");
    expect(await tokens.verify(`${header}.${forgedPayload}.${signature}`)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const tokens = createSessionTokens(secret, { lifetimeSeconds: 60 });
    const issuedAt = new Date("2026-01-01T00:00:00Z");
    const token = await tokens.sign("user-123", issuedAt);
    expect(await tokens.verify(token, new Date("2026-01-01T00:00:59Z"))).toBe("user-123");
    expect(await tokens.verify(token, new Date("2026-01-01T00:01:01Z"))).toBeNull();
  });

  it("rejects an unsigned token (alg: none)", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ sub: "user-123", iss: "depguard" })).toString("base64url");
    expect(await createSessionTokens(secret).verify(`${header}.${payload}.`)).toBeNull();
  });

  it("rejects a valid JWT from another issuer with the same secret", async () => {
    const foreign = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-123")
      .setIssuer("someone-else")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(secret));
    expect(await createSessionTokens(secret).verify(foreign)).toBeNull();
  });

  it("rejects garbage", async () => {
    expect(await createSessionTokens(secret).verify("not.a.jwt")).toBeNull();
    expect(await createSessionTokens(secret).verify("")).toBeNull();
  });
});
