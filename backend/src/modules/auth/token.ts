import { jwtVerify, SignJWT } from "jose";

const ISSUER = "depguard";
const ALGORITHM = "HS256";
export const SESSION_LIFETIME_SECONDS = 24 * 60 * 60; // 1 day

export interface SessionTokens {
  /** Signs a token whose subject is the user id. `now` is only for tests. */
  sign(userId: string, now?: Date): Promise<string>;
  /** The user id if the token is genuine, unexpired and ours; otherwise null. */
  verify(token: string, now?: Date): Promise<string | null>;
}

export function createSessionTokens(
  secret: string,
  { lifetimeSeconds = SESSION_LIFETIME_SECONDS }: { lifetimeSeconds?: number } = {},
): SessionTokens {
  const key = new TextEncoder().encode(secret);

  return {
    async sign(userId, now = new Date()) {
      const iat = Math.floor(now.getTime() / 1000);
      return new SignJWT({})
        .setProtectedHeader({ alg: ALGORITHM })
        .setSubject(userId)
        .setIssuer(ISSUER)
        .setIssuedAt(iat)
        .setExpirationTime(iat + lifetimeSeconds)
        .sign(key);
    },

    async verify(token, now = new Date()) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: [ALGORITHM], // never accept "none" or a different algorithm
          issuer: ISSUER,
          currentDate: now,
        });
        return typeof payload.sub === "string" ? payload.sub : null;
      } catch {
        return null;
      }
    },
  };
}
