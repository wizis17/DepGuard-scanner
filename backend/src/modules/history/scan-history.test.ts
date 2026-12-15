import { describe, expect, it } from "vitest";
import type { ScanSnapshot } from "./compare-scans.js";
import { buildHistory, type ScanForHistory } from "./scan-history.js";

const snap = (findings: [string, string][], unchecked: string[] = []): ScanSnapshot => ({
  packages: unchecked.map((name) => ({ name, version: "1.0.0", unchecked: true })),
  findings: findings.map(([packageName, osvId]) => ({ packageName, version: "1.0.0", osvId, severity: "HIGH", summary: null })),
});

let day = 0;
function scan(id: string, status: ScanForHistory["status"], snapshot: ScanSnapshot = snap([]), packageCount = 10): ScanForHistory {
  day++;
  return {
    id,
    status,
    sourceFileName: "package-lock.json",
    createdAt: new Date(Date.UTC(2026, 10, day)),
    completedAt: null,
    packageCount,
    snapshot,
  };
}

describe("scan history rows (tracker 11.2)", () => {
  it("gives each finished scan its counts and what changed since the previous finished one, newest first", () => {
    const first = scan("s1", "COMPLETED", snap([["lodash", "GHSA-a"], ["ms", "GHSA-m"]]), 137);
    const second = scan("s2", "COMPLETED", snap([["lodash", "GHSA-a"], ["qs", "GHSA-q"], ["qs", "GHSA-r"]]), 139);

    expect(buildHistory([second, first])).toEqual([
      {
        id: "s2",
        status: "COMPLETED",
        sourceFileName: "package-lock.json",
        createdAt: second.createdAt,
        completedAt: null,
        packageCount: 139,
        findingCount: 3,
        uncheckedCount: 0,
        previousScanId: "s1",
        sincePrevious: { new: 2, resolved: 1, notChecked: 0 },
      },
      expect.objectContaining({ id: "s1", findingCount: 2, previousScanId: null, sincePrevious: null }),
    ]);
  });

  it("skips scans that didn't finish when looking for the previous one, and gives them no changes", () => {
    const first = scan("s1", "COMPLETED", snap([["lodash", "GHSA-a"]]));
    const failed = scan("s2", "FAILED");
    const running = scan("s3", "RUNNING");
    const latest = scan("s4", "PARTIAL", snap([], ["lodash"]));

    const rows = buildHistory([latest, running, failed, first]);

    expect(rows.map((r) => [r.id, r.previousScanId, r.sincePrevious])).toEqual([
      ["s4", "s1", { new: 0, resolved: 0, notChecked: 1 }],
      ["s3", null, null],
      ["s2", null, null],
      ["s1", null, null],
    ]);
    expect(rows[0]!.uncheckedCount).toBe(1);
  });

  it("counts a finding once per package and advisory, as the comparison does", () => {
    const row = buildHistory([scan("s1", "COMPLETED", snap([["debug", "GHSA-d"], ["debug", "GHSA-d"]]))])[0]!;
    // Two copies of debug with the same advisory are two saved findings; the table shows saved findings.
    expect(row.findingCount).toBe(2);
  });
});
