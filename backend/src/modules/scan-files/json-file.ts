/**
 * Defensive reading of an uploaded npm file (guide §13): the bytes are only decoded and
 * parsed as JSON, never executed. Messages are safe to show to the user.
 */
import { describeJsonError, findJsonSyntaxError } from "./json-syntax.js";

/** Per file (guide §15). */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type JsonFileResult =
  | { ok: true; json: Record<string, unknown> }
  /** "extension": the wrong kind of file; "content": a .json file whose content is unusable. */
  | { ok: false; kind: "extension" | "content"; message: string };

// fatal: invalid UTF-8 throws instead of becoming U+FFFD, so binaries are rejected.
// ignoreBOM: false (the default) strips a leading byte order mark.
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** `called`: how the messages name the file; an upload shows them on the file's own card. */
export function readJsonFile(file: { originalname: string; buffer: Buffer }, called = "This file"): JsonFileResult {
  // The extension is the only type check that means anything: browsers send
  // "application/json", "text/plain" or nothing depending on the OS.
  if (!/\.json$/i.test(file.originalname)) {
    return { ok: false, kind: "extension", message: "Only .json files can be uploaded." };
  }

  let text: string;
  try {
    text = utf8.decode(file.buffer);
  } catch {
    return content(`${called} isn't a text file.`);
  }
  if (text.trim() === "") return content(`${called} is empty.`);

  let json: unknown;
  try {
    // JSON.parse creates "__proto__" as an own key, never a prototype, and V8 parses
    // iteratively, so deep nesting can't overflow the stack.
    json = JSON.parse(text);
  } catch {
    const where = findJsonSyntaxError(text);
    return content(where ? `${called} isn't valid JSON (${describeJsonError(where)}).` : `${called} isn't valid JSON.`);
  }

  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return content(`${called} must contain a JSON object, like the files npm writes.`);
  }
  return { ok: true, json: json as Record<string, unknown> };
}

const content = (message: string): JsonFileResult => ({ ok: false, kind: "content", message });
