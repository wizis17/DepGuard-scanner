import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

// argon2id with the OWASP Password Storage Cheat Sheet minimum: 19 MiB memory, 2 passes,
// 1 lane. Built into Node.js since 24.7, so no native package is needed.
const MEMORY_KIB = 19456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const SALT_LENGTH = 16;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      "argon2id",
      {
        message: password,
        nonce: salt,
        parallelism: PARALLELISM,
        tagLength: TAG_LENGTH,
        memory: MEMORY_KIB,
        passes: PASSES,
      },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

const b64 = (buf: Buffer) => buf.toString("base64").replace(/=+$/, "");

/**
 * Hashes a password into the standard PHC string format, e.g.
 * `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`, so the settings travel with the hash.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const hash = await derive(password, salt);
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${b64(salt)}$${b64(hash)}`;
}

/** True only if `password` matches `stored`. Malformed stored values give false. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  // ["", "argon2id", "v=19", "m=..,t=..,p=..", salt, hash]
  if (parts.length !== 6 || parts[1] !== "argon2id" || parts[2] !== "v=19") return false;
  if (parts[3] !== `m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}`) return false;
  const salt = Buffer.from(parts[4] ?? "", "base64");
  const expected = Buffer.from(parts[5] ?? "", "base64");
  if (salt.length !== SALT_LENGTH || expected.length !== TAG_LENGTH) return false;

  const actual = await derive(password, salt);
  return timingSafeEqual(actual, expected);
}
