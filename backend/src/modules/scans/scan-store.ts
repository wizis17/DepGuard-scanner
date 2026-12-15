/** One package found in a scan's lockfile (guide §10, Dependency). */
export interface DependencyRow {
  id: string;
  name: string;
  version: string;
  isDirect: boolean;
  isDev: boolean;
  /** Where the lockfile puts it, e.g. "node_modules/a/node_modules/b". */
  path: string | null;
  /** Why OSV gave no usable answer for this package (tracker 9.3); null if it was checked or the scan hasn't run yet. */
  uncheckedReason: string | null;
}

/** The database's `Severity` enum, most severe first (guide §11). */
export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"] as const;
export type Severity = (typeof SEVERITIES)[number];

/** A scan's status and its totals, for the results page (tracker 12.1, wireframe 6). */
export interface ScanDetail {
  id: string;
  projectId: string;
  projectName: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED";
  sourceFileName: string;
  createdAt: Date;
  completedAt: Date | null;
  /** Safe to show; set only when the scan failed. */
  errorMessage: string | null;
  packages: {
    total: number;
    direct: number;
    /** OSV gave no usable answer for them (9.3). */
    unchecked: number;
    /** Lockfile entries the upload couldn't check (git sources, missing versions, …). */
    skipped: number;
  };
  /** Findings per severity group; every group is present, 0 if none. */
  severityCounts: Record<Severity, number>;
  findingCount: number;
}

/** One finding with its package and advisory, as the results table shows it. */
export interface FindingRow {
  id: string;
  severity: Severity;
  packageName: string;
  version: string;
  isDirect: boolean;
  isDev: boolean;
  path: string | null;
  osvId: string;
  summary: string | null;
  /** The ranges the installed version is in, as npm writes ranges; null if OSV's record didn't confirm one (D36). */
  affectedRange: string | null;
  /** null: the advisory gives no fix (shown as "Not provided", D3). */
  fixedVersion: string | null;
}

/** Like ProjectStore: every method takes the signed-in user's id and only sees that user's data. */
export interface ScanStore {
  /** The scan's packages in display order (see compareDependencies); null if the scan isn't the user's. */
  listDependencies(scanId: string, userId: string): Promise<DependencyRow[] | null>;
  /** The scan with its totals; null if it isn't the user's. */
  getScan(scanId: string, userId: string): Promise<ScanDetail | null>;
  /** The scan's findings in display order (see compareFindings), only the given severities if any; null if not the user's. */
  listFindings(scanId: string, userId: string, severities?: Severity[]): Promise<FindingRow[] | null>;
}

/** Zero for every severity group. */
export const noFindings = (): Record<Severity, number> => ({ CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 });

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * By name (code-point order), then the direct copy before nested copies, then by path. Sorted in
 * code rather than SQL so the order doesn't depend on the database's collation: the Alpine image
 * we use sorts by code point, but glibc's en_US ignores punctuation ("@types/ms" among the t's).
 */
export function compareDependencies(a: DependencyRow, b: DependencyRow) {
  return byCodePoint(a.name, b.name) || Number(b.isDirect) - Number(a.isDirect) || byCodePoint(a.path ?? "", b.path ?? "");
}

/**
 * Wireframe 6's order: severity (Critical first, Unknown last), then direct before transitive,
 * then package name, version and advisory id. No invented "risk score" (guide §11).
 */
export function compareFindings(a: FindingRow, b: FindingRow) {
  return (
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
    Number(b.isDirect) - Number(a.isDirect) ||
    byCodePoint(a.packageName, b.packageName) ||
    byCodePoint(a.version, b.version) ||
    byCodePoint(a.osvId, b.osvId)
  );
}
