import { randomUUID } from "node:crypto";
import type { SnapshotFinding } from "../modules/history/compare-scans.js";
import type { ComparedScan, HistoryStore } from "../modules/history/history-store.js";
import { buildHistory } from "../modules/history/scan-history.js";
import type { SkippedEntry } from "../modules/parser/lockfile.js";
import type { ManifestWarning } from "../modules/parser/manifest-check.js";
import type { OwnershipStore } from "../modules/ownership/ownership-store.js";
import type { ProjectDetail, ProjectStore, ProjectSummary, ScanSummary } from "../modules/projects/project-store.js";
import { suggestFix } from "../modules/remediation/suggest-fix.js";
import { pathsTo, type GraphPackage } from "../modules/scans/dependency-paths.js";
import {
  compareDependencies,
  compareFindings,
  noFindings,
  osvUrl,
  webLinksOnly,
  type DependencyRow,
  type FindingDetail,
  type FindingRow,
  type ScanStore,
} from "../modules/scans/scan-store.js";

/** A finding as tests give it: the package by name and version, plus what the scan run and advisory would add. */
type MemoryFinding = SnapshotFinding & {
  id?: string;
  affectedRange?: string | null;
  fixedVersion?: string | null;
  aliases?: string[];
  severitySource?: FindingDetail["severitySource"];
  cvssScore?: number | null;
  cvssVector?: string | null;
  references?: { type: string; url: string }[];
};

/** A saved package; `requiredBy` stays inside the store, like the Prisma column. */
type MemoryDependency = DependencyRow & { requiredBy: string[] };

interface Row {
  userId: string;
  project: Omit<ProjectSummary, "lastScanAt" | "linkedRepo">;
  scans: ScanSummary[]; // newest first
  order: number; // breaks ties when two projects change in the same millisecond
}

function summary(row: Row): ProjectSummary {
  const newest = row.scans[0];
  const source = newest?.source;
  return {
    ...row.project,
    lastScanAt: newest?.createdAt ?? null,
    linkedRepo: source ? { repo: source.repo, ref: source.ref, path: newest.sourceFileName } : null,
  };
}

/**
 * Projects and scans kept in Maps, plus an ownership store that reads the same Maps.
 * For HTTP tests.
 */
export function createMemoryProjectStore() {
  const rows = new Map<string, Row>();
  /** Scan id → its project id, packages, skipped entries and warnings. Deleting a project hides its scans, like the cascade. */
  const scanRows = new Map<
    string,
    { projectId: string; dependencies: MemoryDependency[]; skipped: SkippedEntry[]; warnings: ManifestWarning[]; findings: MemoryFinding[] }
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
    async addScan(projectId, userId, { sourceFileName, dependencies, skipped = [], warnings = [], source }) {
      const row = mine(projectId, userId);
      if (!row) return null;
      const scan: ScanSummary = {
        id: randomUUID(),
        status: "PENDING",
        sourceFileName,
        createdAt: new Date(),
        completedAt: null,
        findingCount: 0,
        source: source ? { ...source } : null,
      };
      row.scans.unshift(scan);
      scanRows.set(scan.id, {
        projectId,
        dependencies: dependencies.map(({ name, version, isDirect, isDev, path, requiredBy }) => ({
          id: randomUUID(),
          name,
          version,
          isDirect,
          isDev,
          path,
          uncheckedReason: null,
          requiredBy: [...requiredBy],
        })),
        skipped: structuredClone(skipped),
        warnings: structuredClone(warnings),
        findings: [],
      });
      return { ...scan, source: scan.source && { ...scan.source } };
    },
  };

  /** The scan's packages as a graph for the dependency paths (D40). */
  const graphOf = (scanId: string) =>
    new Map<string, GraphPackage>(
      scanRows.get(scanId)!.dependencies.map((d) => [d.path!, { key: d.path!, name: d.name, version: d.version, requiredBy: d.requiredBy }]),
    );
  const pathsRecorded = (scanId: string) => scanRows.get(scanId)!.dependencies.some((d) => d.requiredBy.length > 0);

  /** A finding joined with its package copy, as the Prisma store gives it. */
  const findingRows = (scanId: string): FindingRow[] => {
    const scan = scanRows.get(scanId)!;
    const graph = graphOf(scanId);
    const recorded = pathsRecorded(scanId);
    return scan.findings.map((f) => {
      const dependency = scan.dependencies.find((d) => d.name === f.packageName && d.version === f.version)!;
      const shortest = recorded ? pathsTo(dependency.path!, graph, 1).paths[0] : undefined;
      return {
        id: f.id!,
        severity: f.severity,
        packageName: f.packageName,
        version: f.version,
        isDirect: dependency.isDirect,
        isDev: dependency.isDev,
        path: dependency.path,
        osvId: f.osvId,
        summary: f.summary,
        affectedRange: f.affectedRange ?? null,
        fixedVersion: f.fixedVersion ?? null,
        via: shortest ? shortest.flatMap((step) => (step.kind === "package" ? [step.name] : [])) : null,
      };
    });
  };

  const scans: ScanStore = {
    async listDependencies(scanId, userId) {
      const scan = myScan(scanId, userId);
      return scan ? scan.dependencies.map(({ requiredBy: _inside, ...dependency }) => ({ ...dependency })).sort(compareDependencies) : null;
    },
    async getScan(scanId, userId) {
      const scan = myScan(scanId, userId);
      if (!scan) return null;
      const { summary } = summaryOf(scanId);
      const severityCounts = noFindings();
      for (const f of scan.findings) severityCounts[f.severity]++;
      return {
        id: scanId,
        projectId: scan.projectId,
        projectName: rows.get(scan.projectId)!.project.name,
        status: summary.status,
        sourceFileName: summary.sourceFileName,
        source: summary.source && { ...summary.source },
        createdAt: summary.createdAt,
        completedAt: summary.completedAt,
        errorMessage: null,
        packages: {
          total: scan.dependencies.length,
          direct: scan.dependencies.filter((d) => d.isDirect).length,
          unchecked: scan.dependencies.filter((d) => d.uncheckedReason !== null).length,
          skipped: scan.skipped.length,
        },
        severityCounts,
        findingCount: scan.findings.length,
      };
    },
    async getReport(scanId, userId) {
      const scan = await scans.getScan(scanId, userId);
      const dependencies = await scans.listDependencies(scanId, userId);
      if (!scan || !dependencies) return null;
      const saved = scanRows.get(scanId)!.findings;
      const findings = findingRows(scanId)
        .map((row) => {
          const shortest = pathsRecorded(scanId) ? pathsTo(row.path!, graphOf(scanId), 1).paths[0] : undefined;
          return { ...row, aliases: saved.find((f) => f.id === row.id)!.aliases ?? [], remediation: suggestFix(row, shortest) };
        })
        .sort(compareFindings);
      const unchecked = dependencies.flatMap((d) => (d.uncheckedReason === null ? [] : [{ name: d.name, version: d.version, reason: d.uncheckedReason }]));
      return { scan, findings, unchecked };
    },
    async getFinding(findingId, userId) {
      for (const [scanId, scan] of scanRows) {
        const f = scan.findings.find((x) => x.id === findingId);
        if (!f || !myScan(scanId, userId)) continue;
        const row = findingRows(scanId).find((x) => x.id === findingId)!;
        const { paths, more } = pathsRecorded(scanId) ? pathsTo(row.path!, graphOf(scanId)) : { paths: [], more: false };
        return {
          ...row,
          scanId,
          aliases: f.aliases ?? [],
          severitySource: f.severitySource ?? (f.severity === "UNKNOWN" ? "none" : "github"),
          cvssScore: f.cvssScore ?? null,
          cvssVector: f.cvssVector ?? null,
          advisoryUrl: osvUrl(f.osvId),
          references: webLinksOnly(f.references ?? []),
          paths,
          morePaths: more,
          pathsRecorded: pathsRecorded(scanId),
          remediation: suggestFix(row, paths[0]),
        };
      }
      return null;
    },
    async rescan(scanId, userId) {
      const source = myScan(scanId, userId);
      if (!source) return null;
      const { summary: earlier } = summaryOf(scanId);
      if (earlier.status === "PENDING" || earlier.status === "RUNNING") return { ok: false, reason: "in-progress" };
      // Like an upload of the same packages: nothing checked yet, no findings.
      const scan = await store.addScan(source.projectId, rows.get(source.projectId)!.userId, {
        sourceFileName: earlier.sourceFileName,
        dependencies: source.dependencies.map(({ name, version, isDirect, isDev, path, requiredBy }) => ({ name, version, isDirect, isDev, path, requiredBy })),
        skipped: source.skipped,
        warnings: source.warnings,
        source: earlier.source ?? undefined,
      });
      return { ok: true, scan: scan! };
    },
    async listFindings(scanId, userId, severities) {
      if (!myScan(scanId, userId)) return null;
      return findingRows(scanId)
        .filter((f) => !severities || severities.includes(f.severity))
        .sort(compareFindings);
    },
  };

  const ownership: OwnershipStore = {
    async isOwner(resource, id, userId) {
      if (resource === "project") return mine(id, userId) !== undefined;
      if (resource === "scan") return myScan(id, userId) !== undefined;
      if (resource === "finding") return [...scanRows].some(([scanId, scan]) => scan.findings.some((f) => f.id === id) && myScan(scanId, userId));
      return false;
    },
  };

  /** The saved scan summary (status, counts) and its details, by scan id. */
  const summaryOf = (scanId: string) => {
    const scan = scanRows.get(scanId)!;
    return { scan, summary: rows.get(scan.projectId)!.scans.find((s) => s.id === scanId)! };
  };

  const snapshotOf = (scanId: string) => {
    const { scan } = summaryOf(scanId);
    return {
      packages: scan.dependencies.map((d) => ({ name: d.name, version: d.version, unchecked: d.uncheckedReason !== null })),
      findings: scan.findings.map((f) => ({ ...f })),
    };
  };

  /** Same rules as the Prisma history store, over the Maps. */
  const history: HistoryStore = {
    async history(projectId, userId) {
      const row = mine(projectId, userId);
      if (!row) return null;
      return buildHistory(
        row.scans.map((s) => ({ ...s, packageCount: scanRows.get(s.id)!.dependencies.length, snapshot: snapshotOf(s.id) })),
      );
    },
    async pair(scanId, withScanId, userId) {
      const current = myScan(scanId, userId);
      const base = myScan(withScanId, userId);
      if (!current || !base || current.projectId !== base.projectId) return null;
      const compared = (id: string): ComparedScan => {
        const { summary } = summaryOf(id);
        return { id, status: summary.status, sourceFileName: summary.sourceFileName, createdAt: summary.createdAt, snapshot: snapshotOf(id) };
      };
      return { current: compared(scanId), base: compared(withScanId) };
    },
  };

  /** What the scan run would save (tests stand in for it): status, findings, and packages it couldn't check. */
  const finishScan = (
    scanId: string,
    { status, findings, unchecked = [] }: { status: ScanSummary["status"]; findings: MemoryFinding[]; unchecked?: string[] },
  ) => {
    const { scan, summary } = summaryOf(scanId);
    Object.assign(summary, { status, completedAt: new Date(), findingCount: findings.length });
    scan.findings = findings.map((f) => ({ ...f, id: f.id ?? randomUUID() }));
    for (const d of scan.dependencies) d.uncheckedReason = unchecked.includes(d.name) ? "OSV answered HTTP 503" : null;
  };

  /** What was saved with a scan besides its packages, for tests to check. */
  const savedScan = (scanId: string) => {
    const scan = scanRows.get(scanId);
    return scan ? { skipped: structuredClone(scan.skipped), warnings: structuredClone(scan.warnings) } : undefined;
  };

  return { store, scans, ownership, savedScan, history, finishScan };
}
