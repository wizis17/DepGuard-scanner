import { checkLockfileShape } from "../parser/lockfile.js";
import { readJsonFile } from "./json-file.js";

export type Slot = "lockfile" | "manifest";

/**
 * Where the files come from. The checks are the same, but the advice differs: a person can choose or
 * remove a file they upload, while a file in a GitHub repository has to be fixed there. The messages
 * for a repository also name the file, because they are shown together, not on each file's own card.
 */
export type FileOrigin = "upload" | "repository";

/** On success the parsed file comes back too, so callers don't parse it a second time. */
export type FileCheck =
  | { ok: true; lockfileVersion: number | null; json: Record<string, unknown> }
  | { ok: false; message: string };

/**
 * Checked across both files (tracker 7.3): a lockfile v1 doesn't say which packages are direct,
 * so package.json must come with it. The upload's text is also in test-fixtures/upload-checks.json.
 */
export const LOCKFILE_V1_NEEDS_MANIFEST: Record<FileOrigin, string> = {
  upload: "Your package-lock.json is version 1, which doesn't say which packages you added yourself. Choose your package.json here too.",
  repository:
    "This package-lock.json is version 1, which doesn't say which packages you added yourself, and there is no package.json beside it. Add package.json to the repository, then scan again.",
};

/** What to do about a bad package.json. It is optional in an upload, so that says how to go on without it (wireframe 4). */
export const FIX_MANIFEST: Record<FileOrigin, string> = {
  upload: "Fix it, or remove it to scan the lockfile alone.",
  repository: "Fix it in the repository, then scan again.",
};

const LOCKFILE_AS_MANIFEST: Record<FileOrigin, string> = {
  upload: "This is a package-lock.json, not a package.json. Choose package.json here, or remove it.",
  repository: `package.json is really a package-lock.json. ${FIX_MANIFEST.repository}`,
};

const FILE_NAMES: Record<Slot, string> = { lockfile: "package-lock.json", manifest: "package.json" };

/**
 * All checks for one file except size (tracker 6.2, 6.3). The browser runs the same checks before an
 * upload (frontend/src/scan-files.ts); test-fixtures/upload-checks.json keeps them identical.
 */
export function checkScanFile(slot: Slot, file: { originalname: string; buffer: Buffer }, origin: FileOrigin = "upload"): FileCheck {
  const read = readJsonFile(file, origin === "repository" ? FILE_NAMES[slot] : undefined);
  if (!read.ok) {
    const advice = slot === "manifest" && read.kind === "content" ? ` ${FIX_MANIFEST[origin]}` : "";
    return { ok: false, message: read.message + advice };
  }

  if (slot === "lockfile") {
    const shape = checkLockfileShape(read.json);
    return shape.ok
      ? { ok: true, lockfileVersion: shape.lockfileVersion, json: read.json }
      : { ok: false, message: shape.message };
  }

  if ("lockfileVersion" in read.json) {
    return { ok: false, message: LOCKFILE_AS_MANIFEST[origin] };
  }
  return { ok: true, lockfileVersion: null, json: read.json };
}
