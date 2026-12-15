/** A package the scan run asks OSV about; `id` is its Dependency row. */
export interface PackageToCheck {
  id: string;
  name: string;
  version: string;
}

export interface ScanToRun {
  dependencies: PackageToCheck[];
  /** Lockfile entries the upload couldn't check (git sources, missing versions, …). */
  skippedCount: number;
}

export interface UncheckedPackage {
  dependencyId: string;
  /** Why OSV gave no usable answer; shown to the user. */
  reason: string;
}

/** One advisory affecting one package of the scan (a ScanFinding row, guide §10). */
export interface FoundVulnerability {
  dependencyId: string;
  /** The advisory's OSV id; its Vulnerability row was saved when the record was fetched. */
  osvId: string;
  /** The ranges the installed version is in, written as npm writes ranges; null if OSV's record didn't confirm one. */
  affectedRange: string | null;
  /** The version to upgrade to; null if the advisory gives none (shown as "Not provided"). */
  fixedVersion: string | null;
}

/**
 * What the scan run (tracker 9.3) reads and writes. It runs on its own, not for a signed-in user,
 * so it takes only the scan id; ownership was checked when the scan was queued.
 */
export interface ScanRunStore {
  /** PENDING → RUNNING (with a start time) in one step; null if the scan isn't PENDING, so a scan runs once. */
  start(scanId: string): Promise<ScanToRun | null>;
  /** Saves, in one transaction, the end status, the finish time, the reason for each package that couldn't be checked and the findings. */
  finish(
    scanId: string,
    outcome: { status: "COMPLETED" | "PARTIAL"; unchecked: UncheckedPackage[]; findings: FoundVulnerability[] },
  ): Promise<void>;
  /** FAILED, with a message that is safe to show. */
  fail(scanId: string, errorMessage: string): Promise<void>;
  /**
   * At server start (D36): scans left RUNNING by a stopped server go back to PENDING; returns the
   * ids of all PENDING scans, oldest first, so they can be run.
   */
  requeueInterrupted(): Promise<string[]>;
}
