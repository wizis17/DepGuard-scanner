import { SEVERITIES, type ReportFinding, type ScanReport } from "../scans/scan-store.js";
import { fixText, SEVERITY_LABEL } from "./report-text.js";

/** One finding as a row of the PDF's table (tracker 13.2). */
export interface ReportRow {
  severity: string;
  pkg: string;
  kind: string;
  advisory: string;
  range: string;
  fixed: string;
  fix: string;
}

/** Everything the PDF says, in its own words; the renderer only lays it out. */
export interface ReportContent {
  title: string;
  scanLine: string;
  /** Where a GitHub import came from (tracker 13.4); null for an upload. */
  repoLine: string | null;
  packagesLine: string;
  source: string;
  totals: { label: string; count: number }[];
  rows: ReportRow[];
  /** Said instead of the table when the scan found nothing. */
  empty: string | null;
  unchecked: string[];
  footer: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");
/** "1 Dec 2026, 14:32" in UTC: the server doesn't know the reader's time zone, so the PDF says UTC. */
const utcDateTime = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;

const rowOf = (f: ReportFinding): ReportRow => ({
  severity: SEVERITY_LABEL[f.severity],
  pkg: `${f.packageName}@${f.version}`,
  kind: `${f.isDirect ? "Direct" : "Transitive"}${f.isDev ? ", dev only" : ""}`,
  advisory: f.aliases.length > 0 ? `${f.osvId} (${f.aliases.join(", ")})` : f.osvId,
  // Missing data is said in words, never guessed (guide §9 step 10, D3).
  range: f.affectedRange ?? "Not given",
  fixed: f.fixedVersion ?? "Not provided",
  fix: fixText(f.remediation),
});

export function reportContent({ scan, findings, unchecked }: ScanReport): ReportContent {
  const status = scan.status === "PARTIAL" ? "Partial: some packages were not checked" : "Completed";
  const { total, direct, unchecked: notChecked, skipped } = scan.packages;
  return {
    title: `Security report: ${scan.projectName}`,
    scanLine: `Scan of ${utcDateTime(scan.createdAt)} UTC · ${scan.sourceFileName} · ${status}`,
    repoLine: scan.source
      ? `Source: github.com/${scan.source.repo} · ${scan.source.ref} · ${scan.source.commit.slice(0, 7)} · ${scan.sourceFileName}`
      : null,
    packagesLine: `${total} packages scanned (${direct} direct), ${notChecked} not checked, ${skipped} skipped`,
    source: "Advisory data from OSV, fetched at scan time.",
    totals: SEVERITIES.map((s) => ({ label: SEVERITY_LABEL[s], count: scan.severityCounts[s] })),
    rows: findings.map(rowOf),
    empty: findings.length === 0 ? "No known vulnerabilities were found in the checked packages." : null,
    unchecked: unchecked.map((p) => `${p.name}@${p.version}: ${p.reason}`),
    footer: 'Known, published vulnerabilities only. Severity and fixed versions are as stated by each advisory; "Not provided" means the advisory has none.',
  };
}
