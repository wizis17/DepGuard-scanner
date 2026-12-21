import type { FieldProblem } from "../../http/invalid-input.js";
import { LockfileParseError, readLockfile, type ParsedLockfile } from "../parser/lockfile.js";
import { compareWithManifest, type ManifestWarning } from "../parser/manifest-check.js";
import { checkScanFile, LOCKFILE_V1_NEEDS_MANIFEST } from "./check-file.js";

export type ScanFile = { originalname: string; buffer: Buffer };

export type ScanFilesResult =
  | { ok: true; parsed: ParsedLockfile; warnings: ManifestWarning[] }
  | { ok: false; problems: FieldProblem[] };

/**
 * Every check on a scan's two files, then the packages read from them (tracker 6.2, 6.3, 7.1, 8.2).
 * Shared by the upload and the GitHub import (tracker 13.4), so both say exactly the same things.
 * Size is checked by the caller, before the bytes are all in memory.
 */
export function readScanFiles(lockfile: ScanFile | undefined, manifest: ScanFile | undefined): ScanFilesResult {
  const problems: FieldProblem[] = [];
  const lockfileCheck = lockfile ? checkScanFile("lockfile", lockfile) : undefined;
  if (!lockfileCheck) {
    problems.push({ field: "lockfile", message: "Choose your package-lock.json file." });
  } else if (!lockfileCheck.ok) {
    problems.push({ field: "lockfile", message: lockfileCheck.message });
  }
  const manifestCheck = manifest ? checkScanFile("manifest", manifest) : undefined;
  if (manifestCheck && !manifestCheck.ok) {
    problems.push({ field: "manifest", message: manifestCheck.message });
  } else if (!manifestCheck && lockfileCheck?.ok && lockfileCheck.lockfileVersion === 1) {
    problems.push({ field: "manifest", message: LOCKFILE_V1_NEEDS_MANIFEST });
  }
  if (problems.length > 0 || !lockfileCheck?.ok) return { ok: false, problems };

  let parsed: ParsedLockfile;
  try {
    parsed = readLockfile(lockfileCheck.json, manifestCheck?.ok ? manifestCheck.json : undefined);
  } catch (error) {
    // The shape was checked above; what's left is a v1 tree too deeply nested to read.
    if (!(error instanceof LockfileParseError)) throw error;
    return { ok: false, problems: [{ field: "lockfile", message: error.message }] };
  }
  // Tracker 8.2: a package.json that no longer matches the lockfile doesn't stop the scan,
  // but the user is told the result may be out of date.
  const warnings = manifestCheck?.ok ? compareWithManifest(lockfileCheck.json, manifestCheck.json) : [];
  return { ok: true, parsed, warnings };
}
