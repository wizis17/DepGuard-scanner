import type { ReportFinding, ScanDetail, ScanReport } from "../modules/scans/scan-store.js";

/** A finished scan of shop-api, as the report gets it (tracker 13.2). */
export const scanDetail = (over: Partial<ScanDetail> = {}): ScanDetail => ({
  id: "scan-1",
  projectId: "project-1",
  projectName: "shop-api",
  status: "COMPLETED",
  sourceFileName: "package-lock.json",
  source: null,
  createdAt: new Date("2026-12-01T14:32:00Z"),
  completedAt: new Date("2026-12-01T14:33:00Z"),
  errorMessage: null,
  packages: { total: 54, direct: 9, unchecked: 0, skipped: 0 },
  severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, UNKNOWN: 0 },
  findingCount: 1,
  ...over,
});

/** qs 6.7.0, brought in by express, with a fix: the wireframe's example finding. */
export const reportFinding = (over: Partial<ReportFinding> = {}): ReportFinding => ({
  id: "finding-qs",
  severity: "HIGH",
  packageName: "qs",
  version: "6.7.0",
  isDirect: false,
  isDev: false,
  path: "node_modules/qs",
  osvId: "GHSA-hrpp-h998-j3pp",
  summary: "Prototype pollution in qs",
  affectedRange: ">=6.7.0 <6.7.3",
  fixedVersion: "6.7.3",
  via: ["express", "body-parser", "qs"],
  aliases: ["CVE-2022-24999"],
  remediation: {
    kind: "override",
    packageName: "qs",
    fixedVersion: "6.7.3",
    parent: "express",
    override: '"overrides": { "express": { "qs": "6.7.3" } }',
    command: "npm install",
  },
  ...over,
});

export const reportOf = (findings: ReportFinding[], scan: Partial<ScanDetail> = {}, unchecked: ScanReport["unchecked"] = []): ScanReport => ({
  scan: scanDetail({ findingCount: findings.length, ...scan }),
  findings,
  unchecked,
});
