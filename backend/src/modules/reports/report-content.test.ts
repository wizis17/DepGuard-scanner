import { describe, expect, it } from "vitest";
import { reportFinding, reportOf } from "../../test/report-fixture.js";
import { reportContent } from "./report-content.js";

const FOOTER =
  'Known, published vulnerabilities only. Severity and fixed versions are as stated by each advisory; "Not provided" means the advisory has none.';

describe("PDF report content (tracker 13.2, wireframe 9)", () => {
  it("says what was scanned, the totals, each finding and what wasn't checked, in the report's own words", () => {
    const report = reportOf(
      [
        reportFinding({ isDev: true, aliases: ["CVE-2022-24999", "CVE-2022-1"] }),
        reportFinding({
          id: "finding-mal",
          severity: "UNKNOWN",
          packageName: "flatmap-stream",
          version: "0.1.1",
          isDirect: true,
          osvId: "MAL-2025-20690",
          aliases: [],
          affectedRange: null,
          fixedVersion: null,
          remediation: { kind: "none" },
        }),
      ],
      {
        status: "PARTIAL",
        packages: { total: 54, direct: 9, unchecked: 1, skipped: 2 },
        severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, UNKNOWN: 1 },
      },
      [{ name: "ms", version: "2.0.0", reason: "OSV answered HTTP 503" }],
    );

    expect(reportContent(report)).toEqual({
      title: "Security report: shop-api",
      scanLine: "Scan of 1 Dec 2026, 14:32 UTC · package-lock.json · Partial: some packages were not checked",
      packagesLine: "54 packages scanned (9 direct), 1 not checked, 2 skipped",
      source: "Advisory data from OSV, fetched at scan time.",
      totals: [
        { label: "Critical", count: 0 },
        { label: "High", count: 1 },
        { label: "Medium", count: 0 },
        { label: "Low", count: 0 },
        { label: "Unknown", count: 1 },
      ],
      rows: [
        {
          severity: "High",
          pkg: "qs@6.7.0",
          kind: "Transitive, dev only",
          advisory: "GHSA-hrpp-h998-j3pp (CVE-2022-24999, CVE-2022-1)",
          range: ">=6.7.0 <6.7.3",
          fixed: "6.7.3",
          fix: '"overrides": { "express": { "qs": "6.7.3" } } in the root package.json, then npm install',
        },
        { severity: "Unknown", pkg: "flatmap-stream@0.1.1", kind: "Direct", advisory: "MAL-2025-20690", range: "Not given", fixed: "Not provided", fix: "" },
      ],
      empty: null,
      unchecked: ["ms@2.0.0: OSV answered HTTP 503"],
      footer: FOOTER,
    });
  });

  it("says Completed for a completed scan", () => {
    expect(reportContent(reportOf([reportFinding()])).scanLine).toBe("Scan of 1 Dec 2026, 14:32 UTC · package-lock.json · Completed");
  });

  it("says so when nothing was found", () => {
    const content = reportContent(reportOf([], { severityCounts: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 } }));

    expect(content.rows).toEqual([]);
    expect(content.empty).toBe("No known vulnerabilities were found in the checked packages.");
  });
});
