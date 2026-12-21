import type { Remediation } from "../remediation/suggest-fix.js";
import type { Severity } from "../scans/scan-store.js";

export const SEVERITY_LABEL: Record<Severity, string> = { CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low", UNKNOWN: "Unknown" };

/** The suggested fix (D46) as one line for the CSV and PDF reports (tracker 13.2). Empty without a fix. */
export function fixText(remediation: Remediation): string {
  if (remediation.kind === "none") return "";
  const fallback = `Upgrade ${remediation.packageName} to ${remediation.fixedVersion} or later`;
  if (remediation.kind === "upgrade") return remediation.command ?? fallback;
  return remediation.override === null ? fallback : `${remediation.override} in the root package.json, then npm install`;
}

const MAX_SLUG = 50;
const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_SLUG + 1)
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/, "");

/**
 * "depguard-shop-api-2026-12-01.csv". The project name is user input and goes into a header, so
 * only a-z, 0-9 and dashes are kept from it.
 */
export function reportFilename(projectName: string, createdAt: Date, ext: "csv" | "pdf"): string {
  const slug = slugOf(projectName) || "report";
  return `depguard-${slug}-${createdAt.toISOString().slice(0, 10)}.${ext}`;
}
