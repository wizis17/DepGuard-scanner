import type { FieldProblem } from "../../http/invalid-input.js";
import { isStorable } from "../../http/storable.js";
import { LockfileParseError, readLockfile, type ParsedLockfile } from "../parser/lockfile.js";
import { compareWithManifest, type ManifestWarning } from "../parser/manifest-check.js";
import { checkScanFile, FIX_MANIFEST, LOCKFILE_V1_NEEDS_MANIFEST, type FileOrigin } from "./check-file.js";

export type ScanFile = { originalname: string; buffer: Buffer };

// Names with characters the database can't keep (tracker 14.3). npm never writes them, so the file
// was damaged or made by hand: it is refused, not scanned with changed names.
const BAD_LOCKFILE_TEXT = "This lockfile has characters npm never writes. Run npm install to make a new one.";
const BAD_MANIFEST_TEXT: Record<FileOrigin, string> = {
  upload: `This package.json has characters npm never writes. ${FIX_MANIFEST.upload}`,
  repository: `package.json has characters npm never writes. ${FIX_MANIFEST.repository}`,
};

export type ScanFilesResult =
  | { ok: true; parsed: ParsedLockfile; warnings: ManifestWarning[] }
  | { ok: false; problems: FieldProblem[] };

/**
 * Every check on a scan's two files, then the packages read from them (tracker 6.2, 6.3, 7.1, 8.2).
 * Shared by the upload and the GitHub import (tracker 13.4), so both check exactly the same things;
 * `origin` only changes what a message tells the person to do. Size is checked by the caller, before
 * the bytes are all in memory.
 */
export function readScanFiles(lockfile: ScanFile | undefined, manifest: ScanFile | undefined, origin: FileOrigin = "upload"): ScanFilesResult {
  const problems: FieldProblem[] = [];
  const lockfileCheck = lockfile ? checkScanFile("lockfile", lockfile, origin) : undefined;
  if (!lockfileCheck) {
    problems.push({ field: "lockfile", message: "Choose your package-lock.json file." });
  } else if (!lockfileCheck.ok) {
    problems.push({ field: "lockfile", message: lockfileCheck.message });
  }
  const manifestCheck = manifest ? checkScanFile("manifest", manifest, origin) : undefined;
  if (manifestCheck && !manifestCheck.ok) {
    problems.push({ field: "manifest", message: manifestCheck.message });
  } else if (!manifestCheck && lockfileCheck?.ok && lockfileCheck.lockfileVersion === 1) {
    problems.push({ field: "manifest", message: LOCKFILE_V1_NEEDS_MANIFEST[origin] });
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
  if (!isStorable(parsed)) return { ok: false, problems: [{ field: "lockfile", message: BAD_LOCKFILE_TEXT }] };
  // Tracker 8.2: a package.json that no longer matches the lockfile doesn't stop the scan,
  // but the user is told the result may be out of date.
  const warnings = manifestCheck?.ok ? compareWithManifest(lockfileCheck.json, manifestCheck.json) : [];
  if (!isStorable(warnings)) return { ok: false, problems: [{ field: "manifest", message: BAD_MANIFEST_TEXT[origin] }] };
  return { ok: true, parsed, warnings };
}
