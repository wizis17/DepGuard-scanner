import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { z } from "zod";
import { advisorySeverity } from "../matcher/severity.js";
import { SAVE_SCAN_TRANSACTION, sourceColumns, toSource } from "../projects/prisma-project-store.js";
import { OsvRecordSchema } from "../osv/osv-client.js";
import { suggestFix } from "../remediation/suggest-fix.js";
import { pathsTo, type GraphPackage, type PathStep } from "./dependency-paths.js";
import { compareDependencies, compareFindings, noFindings, osvUrl, webLinksOnly, type FindingRow, type ScanStore } from "./scan-store.js";

const ReferencesSchema = z.array(z.looseObject({ type: z.string(), url: z.string() }));

type GraphRow = { lockfilePath: string | null; packageName: string; version: string; requiredBy: string[] };

/** The scan's packages as a graph for the dependency paths (D40); `recorded` is false for scans from before 12.2. */
function graphOf(rows: GraphRow[]) {
  const graph = new Map<string, GraphPackage>();
  for (const d of rows) if (d.lockfilePath) graph.set(d.lockfilePath, { key: d.lockfilePath, name: d.packageName, version: d.version, requiredBy: d.requiredBy });
  return { graph, recorded: rows.some((d) => d.requiredBy.length > 0) };
}

/** The shortest way the package at `path` gets in; undefined if none (e.g. not recorded). */
function shortestOf(path: string | null, { graph }: ReturnType<typeof graphOf>): PathStep[] | undefined {
  return path ? pathsTo(path, graph, 1).paths[0] : undefined;
}

/** "Comes from": the package names on a path, ending with the package; null without a path. */
const namesOf = (path: PathStep[] | undefined): string[] | null => (path ? path.flatMap((step) => (step.kind === "package" ? [step.name] : [])) : null);

const viaOf = (path: string | null, graph: ReturnType<typeof graphOf>) => namesOf(shortestOf(path, graph));

const graphFields = { select: { lockfilePath: true, packageName: true, version: true, requiredBy: true } } as const;
const findingFields = {
  id: true,
  scanId: true,
  affectedRange: true,
  fixedVersion: true,
  dependency: { select: { packageName: true, version: true, isDirect: true, isDev: true, lockfilePath: true } },
  vulnerability: { select: { osvId: true, severity: true, summary: true } },
} as const;

type FindingSelect = {
  id: string;
  affectedRange: string | null;
  fixedVersion: string | null;
  dependency: { packageName: string; version: string; isDirect: boolean; isDev: boolean; lockfilePath: string | null };
  vulnerability: { osvId: string; severity: FindingRow["severity"]; summary: string | null };
};

const toRow = ({ id, affectedRange, fixedVersion, dependency, vulnerability }: FindingSelect, via: string[] | null): FindingRow => ({
  id,
  severity: vulnerability.severity,
  packageName: dependency.packageName,
  version: dependency.version,
  isDirect: dependency.isDirect,
  isDev: dependency.isDev,
  path: dependency.lockfilePath,
  osvId: vulnerability.osvId,
  summary: vulnerability.summary,
  affectedRange,
  fixedVersion,
  via,
});

/** Every query has the owner in its WHERE clause (scan → project → user). */
export function createPrismaScanStore(prisma: PrismaClient): ScanStore {
  const store: ScanStore = {
    async listDependencies(scanId, userId) {
      const scan = await prisma.scan.findFirst({
        where: { id: scanId, project: { userId } },
        select: {
          dependencies: {
            select: { id: true, packageName: true, version: true, isDirect: true, isDev: true, lockfilePath: true, uncheckedReason: true },
          },
        },
      });
      if (!scan) return null;
      return scan.dependencies
        .map((d) => ({
          id: d.id,
          name: d.packageName,
          version: d.version,
          isDirect: d.isDirect,
          isDev: d.isDev,
          path: d.lockfilePath,
          uncheckedReason: d.uncheckedReason,
        }))
        .sort(compareDependencies);
    },

    async getScan(scanId, userId) {
      const scan = await prisma.scan.findFirst({
        where: { id: scanId, project: { userId } },
        select: {
          id: true,
          projectId: true,
          project: { select: { name: true } },
          status: true,
          sourceFileName: true,
          sourceRepo: true,
          sourceRef: true,
          sourceCommit: true,
          createdAt: true,
          completedAt: true,
          errorMessage: true,
          skippedEntries: true,
          _count: { select: { dependencies: true, findings: true } },
        },
      });
      if (!scan) return null;
      // Counted by the database: a scan can have thousands of packages.
      const [direct, unchecked, bySeverity] = await Promise.all([
        prisma.dependency.count({ where: { scanId, isDirect: true } }),
        prisma.dependency.count({ where: { scanId, uncheckedReason: { not: null } } }),
        prisma.scanFinding.findMany({ where: { scanId }, select: { vulnerability: { select: { severity: true } } } }),
      ]);
      const severityCounts = noFindings();
      for (const { vulnerability } of bySeverity) severityCounts[vulnerability.severity]++;
      return {
        id: scan.id,
        projectId: scan.projectId,
        projectName: scan.project.name,
        status: scan.status,
        sourceFileName: scan.sourceFileName,
        source: toSource(scan),
        createdAt: scan.createdAt,
        completedAt: scan.completedAt,
        errorMessage: scan.errorMessage,
        packages: {
          total: scan._count.dependencies,
          direct,
          unchecked,
          skipped: Array.isArray(scan.skippedEntries) ? scan.skippedEntries.length : 0,
        },
        severityCounts,
        findingCount: scan._count.findings,
      };
    },

    async rescan(scanId, userId) {
      // One transaction, like an upload: a scan is never saved with only some of its packages.
      return prisma.$transaction(async (tx) => {
        const source = await tx.scan.findFirst({
          where: { id: scanId, project: { userId } },
          select: {
            projectId: true,
            status: true,
            sourceFileName: true,
            sourceRepo: true,
            sourceRef: true,
            sourceCommit: true,
            skippedEntries: true,
            manifestWarnings: true,
            dependencies: { select: { packageName: true, ecosystem: true, version: true, isDirect: true, isDev: true, lockfilePath: true, requiredBy: true } },
          },
        });
        if (!source) return null;
        if (source.status === "PENDING" || source.status === "RUNNING") return { ok: false, reason: "in-progress" } as const;
        const scan = await tx.scan.create({
          data: {
            projectId: source.projectId,
            sourceFileName: source.sourceFileName,
            ...sourceColumns(toSource(source)),
            skippedEntries: source.skippedEntries as Prisma.InputJsonValue,
            manifestWarnings: source.manifestWarnings as Prisma.InputJsonValue,
          },
          select: { id: true, status: true, sourceFileName: true, createdAt: true, completedAt: true },
        });
        // Not copied: uncheckedReason, findings. The scan run decides both again, from today's OSV data.
        await tx.dependency.createMany({ data: source.dependencies.map((d) => ({ ...d, scanId: scan.id })) });
        return { ok: true, scan: { ...scan, findingCount: 0, source: toSource(source) } } as const;
      }, SAVE_SCAN_TRANSACTION);
    },

    async listFindings(scanId, userId, severities) {
      const scan = await prisma.scan.findFirst({
        where: { id: scanId, project: { userId } },
        select: {
          findings: { where: severities ? { vulnerability: { severity: { in: severities } } } : {}, select: findingFields },
          dependencies: graphFields,
        },
      });
      if (!scan) return null;
      const graph = graphOf(scan.dependencies);
      return scan.findings.map((f) => toRow(f, viaOf(f.dependency.lockfilePath, graph))).sort(compareFindings);
    },

    async getFinding(findingId, userId) {
      const finding = await prisma.scanFinding.findFirst({
        where: { id: findingId, scan: { project: { userId } } },
        select: {
          ...findingFields,
          scan: { select: { dependencies: graphFields } },
          vulnerability: { select: { osvId: true, severity: true, summary: true, aliases: true, cvssVector: true, references: true, record: true } },
        },
      });
      if (!finding) return null;
      const graph = graphOf(finding.scan.dependencies);
      const { paths, more } = graph.recorded && finding.dependency.lockfilePath ? pathsTo(finding.dependency.lockfilePath, graph.graph) : { paths: [], more: false };
      // Source and score are read from the kept record, with the rules of D34; the severity itself is the saved column.
      const record = OsvRecordSchema.safeParse(finding.vulnerability.record);
      const severity = record.success ? advisorySeverity(record.data) : null;
      const references = ReferencesSchema.safeParse(finding.vulnerability.references);
      const row = toRow(finding, viaOf(finding.dependency.lockfilePath, graph));
      return {
        ...row,
        scanId: finding.scanId,
        aliases: finding.vulnerability.aliases,
        severitySource: severity?.source ?? "none",
        cvssScore: severity?.cvssScore ?? null,
        cvssVector: finding.vulnerability.cvssVector,
        advisoryUrl: osvUrl(finding.vulnerability.osvId),
        references: references.success ? webLinksOnly(references.data.map(({ type, url }) => ({ type, url }))) : [],
        paths,
        morePaths: more,
        pathsRecorded: graph.recorded,
        remediation: suggestFix(row, paths[0]),
      };
    },

    // Tracker 13.2: one scan's report data, made from the same rows as the results table and the panel.
    async getReport(scanId, userId) {
      const [scan, dependencies, found] = await Promise.all([
        store.getScan(scanId, userId),
        store.listDependencies(scanId, userId),
        prisma.scan.findFirst({
          where: { id: scanId, project: { userId } },
          select: {
            findings: { select: { ...findingFields, vulnerability: { select: { ...findingFields.vulnerability.select, aliases: true } } } },
            dependencies: graphFields,
          },
        }),
      ]);
      if (!scan || !dependencies || !found) return null;
      const graph = graphOf(found.dependencies);
      const findings = found.findings
        .map((f) => {
          const shortest = shortestOf(f.dependency.lockfilePath, graph);
          const row = toRow(f, namesOf(shortest));
          return { ...row, aliases: f.vulnerability.aliases, remediation: suggestFix(row, shortest) };
        })
        .sort(compareFindings);
      const unchecked = dependencies.flatMap((d) => (d.uncheckedReason === null ? [] : [{ name: d.name, version: d.version, reason: d.uncheckedReason }]));
      return { scan, findings, unchecked };
    },
  };
  return store;
}
