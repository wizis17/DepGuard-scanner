import { osvUrl, type ReportFinding, type ScanReport } from "../scans/scan-store.js";
import { fixText } from "./report-text.js";

const COLUMNS = [
  "severity",
  "package",
  "version",
  "direct",
  "dev",
  "advisory",
  "aliases",
  "summary",
  "affected_range",
  "fixed_version",
  "path",
  "suggested_fix",
  "advisory_url",
] as const;

/**
 * A spreadsheet runs a cell that starts with one of these as a formula. Names come from the
 * uploaded lockfile and summaries from OSV, so such a cell gets a leading ' (OWASP CSV injection).
 */
const FORMULA_START = /^[=+\-@\t\r]/;

/** RFC 4180: a cell with a quote, comma or line break is quoted, and its quotes doubled. */
function cell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const row = (f: ReportFinding): string[] => [
  f.severity,
  f.packageName,
  f.version,
  String(f.isDirect),
  String(f.isDev),
  f.osvId,
  f.aliases.join("; "),
  f.summary ?? "",
  f.affectedRange ?? "",
  f.fixedVersion ?? "",
  f.via?.join(" > ") ?? "",
  fixText(f.remediation),
  osvUrl(f.osvId),
];

/** Tracker 13.2, wireframe 9: one row per finding; a missing value is an empty cell. UTF-8 with a BOM for Excel. */
export function buildCsv(report: ScanReport): string {
  const lines = [COLUMNS.join(","), ...report.findings.map((f) => row(f).map(cell).join(","))];
  return `﻿${lines.map((line) => `${line}\r\n`).join("")}`;
}
