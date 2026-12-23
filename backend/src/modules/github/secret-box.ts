import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Encrypts a secret for the database and reads it back (tracker 13.4, D49). */
export interface SecretBox {
  /** `v1.<iv>.<tag>.<ciphertext>`, each part base64url; a fresh IV every time. */
  seal(plain: string): string;
  /** Throws on anything that isn't a value this key sealed, including a tampered one. */
  open(sealed: string): string;
}

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** AES-256-GCM: the tag makes any change to the stored value fail to open, not decrypt to garbage. */
export function createSecretBox(key: Buffer): SecretBox {
  if (key.length !== 32) throw new RangeError("The token key must be 32 bytes");

  return {
    seal(plain) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv);
      const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return ["v1", iv, cipher.getAuthTag(), ciphertext].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
    },

    open(sealed) {
      const parts = sealed.split(".");
      if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Not a sealed value");
      const [iv, tag, ciphertext] = parts.slice(1).map((part) => Buffer.from(part, "base64url"));
      if (iv!.length !== IV_BYTES || tag!.length !== TAG_BYTES) throw new Error("Not a sealed value");
      const decipher = createDecipheriv(ALGORITHM, key, iv!);
      decipher.setAuthTag(tag!);
      return Buffer.concat([decipher.update(ciphertext!), decipher.final()]).toString("utf8");
    },
  };
}

/** `GITHUB_TOKEN_KEY` as bytes; null unless it is base64 for exactly 32 bytes. */
export function readTokenKey(base64: string): Buffer | null {
  const text = base64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const key = Buffer.from(text, "base64");
  return key.length === 32 ? key : null;
}
