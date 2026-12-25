/**
 * NUL and half a surrogate pair. PostgreSQL refuses NUL in any text, and both inside JSON, so a
 * crafted name would otherwise reach the database and come back as a 500 (tracker 14.3).
 */
const UNSTORABLE = /[\0\p{Surrogate}]/u;

/** True when every string in `value`, keys included, can be saved. Its own stack: deep data can't overflow. */
export function isStorable(value: unknown): boolean {
  const waiting = [value];
  while (waiting.length > 0) {
    const next = waiting.pop();
    if (typeof next === "string") {
      if (UNSTORABLE.test(next)) return false;
    } else if (Array.isArray(next)) {
      for (const item of next) waiting.push(item);
    } else if (typeof next === "object" && next !== null) {
      for (const [key, item] of Object.entries(next)) waiting.push(key, item);
    }
  }
  return true;
}

/** For text a person types. */
export const UNSTORABLE_TEXT = "This has a character that can't be saved. Type it again.";
