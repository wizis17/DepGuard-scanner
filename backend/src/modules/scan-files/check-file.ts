import { checkLockfileShape } from "../parser/lockfile.js";
import { readJsonFile } from "./json-file.js";

export type Slot = "lockfile" | "manifest";

/** On success the parsed file comes back too, so callers don't parse it a second time. */
export type FileCheck =
  | { ok: true; lockfileVersion: number | null; json: Record<string, unknown> }
  | { ok: false; message: string };

/**
 * Checked across both files (tracker 7.3): a lockfile v1 doesn't say which packages are direct,
 * so package.json must come with it. Same text as test-fixtures/upload-checks.json.
 */
export const LOCKFILE_V1_NEEDS_MANIFEST =
  "Your package-lock.json is version 1, which doesn't say which packages you added yourself. Choose your package.json here too.";

/** package.json is optional, so its problems say how to go on without it (wireframe 4). */
const WITHOUT_MANIFEST = " Fix it, or remove it to scan the lockfile alone.";

/**
 * All upload checks for one file except size (tracker 6.2, 6.3). The browser runs the same
 * checks (frontend/src/scan-files.ts); test-fixtures/upload-checks.json keeps them identical.
 */
export function checkScanFile(slot: Slot, file: { originalname: string; buffer: Buffer }): FileCheck {
  const read = readJsonFile(file);
  if (!read.ok) {
    const suffix = slot === "manifest" && read.kind === "content" ? WITHOUT_MANIFEST : "";
    return { ok: false, message: read.message + suffix };
  }

  if (slot === "lockfile") {
    const shape = checkLockfileShape(read.json);
    return shape.ok
      ? { ok: true, lockfileVersion: shape.lockfileVersion, json: read.json }
      : { ok: false, message: shape.message };
  }

  if ("lockfileVersion" in read.json) {
    return { ok: false, message: "This is a package-lock.json, not a package.json. Choose package.json here, or remove it." };
  }
  return { ok: true, lockfileVersion: null, json: read.json };
}
