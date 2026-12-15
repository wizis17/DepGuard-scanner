import { randomUUID } from "node:crypto";
import type { SkippedEntry } from "../modules/parser/lockfile.js";
import type { ManifestWarning } from "../modules/parser/manifest-check.js";
import type { OwnershipStore } from "../modules/ownership/ownership-store.js";
import type { ProjectDetail, ProjectStore, ProjectSummary, ScanSummary } from "../modules/projects/project-store.js";
import { compareDependencies, type DependencyRow, type ScanStore } from "../modules/scans/scan-store.js";

interface Row {
  userId: string;
  project: Omit<ProjectSummary, "lastScanAt">;
  scans: ScanSummary[]; // newest first
  order: number; // breaks ties when two projects change in the same millisecond
}

const summary = (row: Row): ProjectSummary => ({ ...row.project, lastScanAt: row.scans[0]?.createdAt ?? null });

/**
 * Projects and scans kept in Maps, plus an ownership store that reads the same Maps.
 * For HTTP tests.
 */
export function createMemoryProjectStore() {
  const rows = new Map<string, Row>();
  /** Scan id → its project id, packages, skipped entries and warnings. Deleting a project hides its scans, like the cascade. */
  const scanRows = new Map<
    string,
    { projectId: string; dependencies: DependencyRow[]; skipped: SkippedEntry[]; warnings: ManifestWarning[] }
  >();
  let counter = 0;

  const mine = (id: string, userId: string) => {
    const row = rows.get(id);
    return row && row.userId === userId ? row : undefined;
  };

  const myScan = (id: string, userId: string) => {
    const scan = scanRows.get(id);
    return scan && mine(scan.projectId, userId) ? scan : undefined;
  };

  const store: ProjectStore = {
    async listForUser(userId) {
      return [...rows.values()]
        .filter((row) => row.userId === userId)
        .sort((a, b) => b.project.updatedAt.getTime() - a.project.updatedAt.getTime() || b.order - a.order)
        .map(summary);
    },
    async create(userId, { name, description }) {
      const now = new Date();
      const row: Row = {
        userId,
        project: { id: randomUUID(), name, description, createdAt: now, updatedAt: now },
        scans: [],
        order: ++counter,
      };
      rows.set(row.project.id, row);
      return summary(row);
    },
    async get(id, userId): Promise<ProjectDetail | null> {
      const row = mine(id, userId);
      return row ? { ...summary(row), scans: row.scans.map((scan) => ({ ...scan })) } : null;
    },
    async update(id, userId, changes) {
      const row = mine(id, userId);
      if (!row) return null;
      Object.assign(row.project, changes, { updatedAt: new Date() });
      row.order = ++counter;
      return summary(row);
    },
    async delete(id, userId) {
      return mine(id, userId) ? rows.delete(id) : false;
    },
    async addScan(projectId, userId, { sourceFileName, dependencies, skipped = [], warnings = [] }) {
      const row = mine(projectId, userId);
      if (!row) return null;
      const scan: ScanSummary = { id: randomUUID(), status: "PENDING", sourceFileName, createdAt: new Date(), completedAt: null, findingCount: 0 };
      row.scans.unshift(scan);
      scanRows.set(scan.id, {
        projectId,
        dependencies: dependencies.map(({ name, version, isDirect, isDev, path }) => ({
          id: randomUUID(),
          name,
          version,
          isDirect,
          isDev,
          path,
          uncheckedReason: null,
        })),
        skipped: structuredClone(skipped),
        warnings: structuredClone(warnings),
      });
      return { ...scan };
    },
  };

  const scans: ScanStore = {
    async listDependencies(scanId, userId) {
      const scan = myScan(scanId, userId);
      return scan ? scan.dependencies.map((dependency) => ({ ...dependency })).sort(compareDependencies) : null;
    },
  };

  const ownership: OwnershipStore = {
    async isOwner(resource, id, userId) {
      if (resource === "project") return mine(id, userId) !== undefined;
      if (resource === "scan") return myScan(id, userId) !== undefined;
      return false;
    },
  };

  /** What was saved with a scan besides its packages, for tests to check. */
  const savedScan = (scanId: string) => {
    const scan = scanRows.get(scanId);
    return scan ? { skipped: structuredClone(scan.skipped), warnings: structuredClone(scan.warnings) } : undefined;
  };

  return { store, scans, ownership, savedScan };
}
