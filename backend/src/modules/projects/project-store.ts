import type { ScanStatus } from "../../generated/prisma/enums.js";
import type { LockfileDependency, SkippedEntry } from "../parser/lockfile.js";
import type { ManifestWarning } from "../parser/manifest-check.js";

export interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** When the newest scan was started; null if the project was never scanned. */
  lastScanAt: Date | null;
  /** The repo the newest scan came from (tracker 13.5); null when it was uploaded, or there is none. */
  linkedRepo: LinkedRepo | null;
}

/** Where a project's newest scan was read from, so "Scan now" can read the same lockfile again. */
export interface LinkedRepo {
  /** "owner/name". */
  repo: string;
  /** The branch. */
  ref: string;
  /** The lockfile's path in the repo. */
  path: string;
}

/** Where a GitHub import came from (tracker 13.4, D49). */
export interface ScanSource {
  /** "owner/name". */
  repo: string;
  /** The branch. */
  ref: string;
  /** The full 40-character commit SHA. */
  commit: string;
}

export interface ScanSummary {
  id: string;
  status: ScanStatus;
  sourceFileName: string;
  createdAt: Date;
  completedAt: Date | null;
  /** Advisories found; shown next to the status so a finished scan with findings never looks clean (D36). */
  findingCount: number;
  /** The repo, branch and commit of a GitHub import; null for an upload. */
  source: ScanSource | null;
}

export interface ProjectDetail extends ProjectSummary {
  /** Newest first. */
  scans: ScanSummary[];
}

export interface NewProject {
  name: string;
  description: string | null;
}

export type ProjectChanges = Partial<NewProject>;

export interface NewScan {
  /** Name of the uploaded lockfile, shown in the scan history. */
  sourceFileName: string;
  /** Packages read from the lockfile; saved with the scan in the same transaction (tracker 7.1). */
  dependencies: LockfileDependency[];
  /** Lockfile entries that can't be checked; kept so the finished scan can say it is PARTIAL (tracker 9.3). */
  skipped?: SkippedEntry[];
  /** Where package.json and the lockfile disagree (tracker 8.2); kept with the scan. */
  warnings?: ManifestWarning[];
  /** Set for a GitHub import (tracker 13.4). */
  source?: ScanSource;
}

/**
 * Every method takes the signed-in user's id and only ever touches that user's projects,
 * so a mistake in a route can't reach someone else's data (defence in depth behind
 * requireOwner). "Not found" and "someone else's" look the same: null or false.
 */
export interface ProjectStore {
  /** The user's projects, most recently changed first. */
  listForUser(userId: string): Promise<ProjectSummary[]>;
  create(userId: string, project: NewProject): Promise<ProjectSummary>;
  get(id: string, userId: string): Promise<ProjectDetail | null>;
  update(id: string, userId: string, changes: ProjectChanges): Promise<ProjectSummary | null>;
  /** Deletes the project and (by cascade) its scans, dependencies, findings and reports. */
  delete(id: string, userId: string): Promise<boolean>;
  /** Queues a new scan (status PENDING) with its packages on the user's project; null if it isn't theirs. */
  addScan(projectId: string, userId: string, scan: NewScan): Promise<ScanSummary | null>;
}
