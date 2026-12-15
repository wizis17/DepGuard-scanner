import type { ScanSnapshot } from "./compare-scans.js";
import type { HistoryRow, ScanStatus } from "./scan-history.js";

/** One scan loaded for a comparison: what it is, and everything it saw. */
export interface ComparedScan {
  id: string;
  status: ScanStatus;
  sourceFileName: string;
  createdAt: Date;
  snapshot: ScanSnapshot;
}

/** Like the other stores, every method takes the signed-in user's id and only sees that user's data. */
export interface HistoryStore {
  /** The project's scans for the history table, newest first; null if the project isn't the user's. */
  history(projectId: string, userId: string): Promise<HistoryRow[] | null>;
  /** Both scans, if both are the user's and in the same project; null otherwise (one 404 for every case, guide D5). */
  pair(scanId: string, withScanId: string, userId: string): Promise<{ current: ComparedScan; base: ComparedScan } | null>;
}
