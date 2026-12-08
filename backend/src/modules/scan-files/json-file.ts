/**
 * Defensive reading of an uploaded npm file (guide §13): the bytes are only decoded and
 * parsed as JSON, never executed. Messages are safe to show to the user.
 */

/** Per file (guide §15). */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type JsonFileResult = { ok: true; json: Record<string, unknown> } | { ok: false; message: string };

// fatal: invalid UTF-8 throws instead of becoming U+FFFD, so binaries are rejected.
// ignoreBOM: false (the default) strips a leading byte order mark.
const utf8 = new TextDecoder("utf-8", { fatal: true });

export function readJsonFile(file: { originalname: string; buffer: Buffer }): JsonFileResult {
  // The extension is the only type check that means anything: browsers send
  // "application/json", "text/plain" or nothing depending on the OS.
  if (!/\.json$/i.test(file.originalname)) return fail("Only .json files can be uploaded.");

  let text: string;
  try {
    text = utf8.decode(file.buffer);
  } catch {
    return fail("This file isn't valid JSON.");
  }
  if (text.trim() === "") return fail("This file is empty.");

  let json: unknown;
  try {
    // JSON.parse creates "__proto__" as an own key, never a prototype, and V8 parses
    // iteratively, so deep nesting can't overflow the stack.
    json = JSON.parse(text);
  } catch {
    return fail("This file isn't valid JSON.");
  }

  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return fail("This file must contain a JSON object, like the files npm writes.");
  }
  return { ok: true, json: json as Record<string, unknown> };
}

const fail = (message: string): JsonFileResult => ({ ok: false, message });
