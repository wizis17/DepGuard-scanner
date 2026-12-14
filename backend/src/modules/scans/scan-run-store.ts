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

/**
 * What the scan run (tracker 9.3) reads and writes. It runs on its own, not for a signed-in user,
 * so it takes only the scan id; ownership was checked when the scan was queued.
 */
export interface ScanRunStore {
  /** PENDING → RUNNING (with a start time) in one step; null if the scan isn't PENDING, so a scan runs once. */
  start(scanId: string): Promise<ScanToRun | null>;
  /** Saves the end status, the finish time and the reason for each package that couldn't be checked. */
  finish(scanId: string, outcome: { status: "COMPLETED" | "PARTIAL"; unchecked: UncheckedPackage[] }): Promise<void>;
  /** FAILED, with a message that is safe to show. */
  fail(scanId: string, errorMessage: string): Promise<void>;
}
