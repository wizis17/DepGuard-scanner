import { countChanges, type ScanSnapshot } from "./compare-scans.js";

export type ScanStatus = "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED";

/** A scan as the history needs it. The snapshot's packages may be only the unchecked ones: that is all countChanges reads. */
export interface ScanForHistory {
  id: string;
  status: ScanStatus;
  sourceFileName: string;
  createdAt: Date;
  completedAt: Date | null;
  packageCount: number;
  snapshot: ScanSnapshot;
}

/** One row of the history table (wireframe 8). */
export interface HistoryRow {
  id: string;
  status: ScanStatus;
  sourceFileName: string;
  createdAt: Date;
  completedAt: Date | null;
  packageCount: number;
  findingCount: number;
  uncheckedCount: number;
  /** The finished scan this one is compared with; null for the first finished scan and for unfinished ones. */
  previousScanId: string | null;
  sincePrevious: { new: number; resolved: number; notChecked: number } | null;
}

export const isFinished = (status: ScanStatus) => status === "COMPLETED" || status === "PARTIAL";

/**
 * Tracker 11.2. `scans` newest first. Each finished scan is compared with the finished scan
 * before it; queued, running and failed scans have no findings to compare and are skipped.
 */
export function buildHistory(scans: ScanForHistory[]): HistoryRow[] {
  return scans.map((scan, i) => {
    const previous = isFinished(scan.status) ? scans.slice(i + 1).find((older) => isFinished(older.status)) : undefined;
    return {
      id: scan.id,
      status: scan.status,
      sourceFileName: scan.sourceFileName,
      createdAt: scan.createdAt,
      completedAt: scan.completedAt,
      packageCount: scan.packageCount,
      findingCount: scan.snapshot.findings.length,
      uncheckedCount: scan.snapshot.packages.filter((p) => p.unchecked).length,
      previousScanId: previous?.id ?? null,
      sincePrevious: previous ? countChanges(scan.snapshot, previous.snapshot) : null,
    };
  });
}
