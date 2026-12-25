import { describe, expect, it } from "vitest";
import { renderReport, scoreCase, summarizeTimes, totals, type Measurement, type ReportedFinding } from "./evaluation-score.js";
import type { ExpectedScan } from "./evaluation-set.js";

const minimist = { package: "minimist", version: "1.2.5", advisory: "GHSA-min", severity: "CRITICAL" as const, fixedVersion: "1.2.6" };
const braces = { package: "braces", version: "3.0.2", advisory: "GHSA-bra", severity: "HIGH" as const, fixedVersion: "3.0.3" };

const expected: ExpectedScan = {
  kind: "vulnerable",
  about: "two packages",
  sourceCheckedOn: "2026-12-23",
  packages: 2,
  status: "COMPLETED",
  findings: [minimist, braces].map((f) => ({ ...f, via: [f.package], source: "https://example.test" })),
  notAffected: [{ package: "braces", version: "3.0.2", advisory: "GHSA-old", reason: "withdrawn", source: "https://example.test" }],
  skipped: [],
};
const project = { name: "two", expected };

const reported = (f: Omit<ReportedFinding, "confirmed" | "published">, more: Partial<ReportedFinding> = {}): ReportedFinding => ({
  ...f,
  confirmed: true,
  published: "2024-01-01",
  ...more,
});
const scan = (findings: ReportedFinding[], more: { status?: string; packages?: number; unchecked?: string[] } = {}) => ({
  packages: 2,
  status: "COMPLETED",
  findings,
  unchecked: [],
  ...more,
});

describe("scoring one project against its expected answer (tracker 14.2)", () => {
  it("counts every expected finding that was reported", () => {
    expect(scoreCase(project, scan([reported(minimist), reported(braces)]))).toEqual({
      name: "two",
      toRefuse: false,
      refused: false,
      expected: 2,
      found: 2,
      missed: [],
      notMeasured: [],
      mustNotReport: 1,
      wronglyReported: [],
      unexpected: [],
      differences: [],
    });
  });

  it("names a finding that is missing", () => {
    expect(scoreCase(project, scan([reported(minimist)]))).toMatchObject({ found: 1, missed: ["braces@3.0.2 GHSA-bra"], notMeasured: [] });
  });

  it("a finding of a package OSV gave no answer for is not measured, never missed", () => {
    const score = scoreCase(project, scan([reported(minimist)], { status: "PARTIAL", unchecked: ["braces@3.0.2"] }));

    // PARTIAL is only the result of the missing answer, so it isn't a second difference.
    expect(score).toMatchObject({ found: 1, missed: [], notMeasured: ["braces@3.0.2"], differences: [] });
  });

  it("names a finding nobody expected, with the day its advisory was published", () => {
    const extra = reported({ ...braces, advisory: "GHSA-new" }, { published: "2026-12-24" });

    expect(scoreCase(project, scan([reported(minimist), reported(braces), extra]))).toMatchObject({
      found: 2,
      unexpected: ["braces@3.0.2 GHSA-new (published 2026-12-24)"],
      wronglyReported: [],
    });
  });

  it("counts a reported 'must not report' advisory both ways", () => {
    const score = scoreCase(project, scan([reported(minimist), reported(braces), reported({ ...braces, advisory: "GHSA-old" })]));

    expect(score.wronglyReported).toEqual(["braces@3.0.2 GHSA-old"]);
    expect(score.unexpected).toEqual(["braces@3.0.2 GHSA-old (published 2024-01-01)"]);
  });

  it("the same advisory for another version is not the expected finding", () => {
    const score = scoreCase(project, scan([reported(minimist), reported({ ...braces, version: "3.0.1" })]));

    expect(score.missed).toEqual(["braces@3.0.2 GHSA-bra"]);
    expect(score.unexpected).toHaveLength(1);
  });

  it("lists a wrong severity, fixed version, status, package count and an unconfirmed finding", () => {
    const score = scoreCase(
      project,
      scan([reported(minimist, { severity: "LOW" }), reported(braces, { fixedVersion: null, confirmed: false })], { status: "FAILED", packages: 3 }),
    );

    expect(score.found).toBe(2);
    expect(score.differences).toEqual([
      "3 packages read, expected 2",
      "status FAILED, expected COMPLETED",
      "minimist@1.2.5 GHSA-min: severity LOW, expected CRITICAL",
      "braces@3.0.2 GHSA-bra: fixed version none, expected 3.0.3",
      "braces@3.0.2 GHSA-bra: not confirmed by the matcher",
    ]);
  });

  it("a file that was refused although it should be scanned leaves every finding missed", () => {
    const score = scoreCase(project, { rejected: [{ field: "lockfile", message: "Not JSON" }] });

    expect(score).toMatchObject({ found: 0, missed: ["minimist@1.2.5 GHSA-min", "braces@3.0.2 GHSA-bra"], differences: ["refused: Not JSON"] });
  });

  describe("a broken file", () => {
    const broken = { name: "cut-off", expected: { kind: "malformed", about: "", rejected: { field: "lockfile", mentions: "valid JSON" } } };

    it("counts as refused for the expected reason", () => {
      const score = scoreCase(broken, { rejected: [{ field: "lockfile", message: "This isn't valid JSON." }] });
      expect(score).toMatchObject({ toRefuse: true, refused: true, expected: 0, differences: [] });
    });

    it("refused for another reason is a difference", () => {
      const score = scoreCase(broken, { rejected: [{ field: "lockfile", message: "Too large" }] });
      expect(score).toMatchObject({ refused: false, differences: ["refused, but not for the expected reason: Too large"] });
    });

    it("that was scanned is a difference", () => {
      expect(scoreCase(broken, scan([]))).toMatchObject({ refused: false, differences: ["scanned instead of refused"] });
    });
  });
});

describe("totals", () => {
  const full = scoreCase(project, scan([reported(minimist), reported(braces)]));

  it("adds the projects up", () => {
    expect(totals([full, full])).toEqual({
      expected: 4,
      found: 4,
      mustNotReport: 2,
      wronglyReported: 0,
      unexpected: 0,
      toRefuse: 0,
      refused: 0,
      complete: true,
      asExpected: true,
    });
  });

  it("is incomplete when a package wasn't answered for, and not as expected when anything differs", () => {
    const unanswered = scoreCase(project, scan([reported(minimist)], { status: "PARTIAL", unchecked: ["braces@3.0.2"] }));
    const wrongSeverity = scoreCase(project, scan([reported(minimist, { severity: "LOW" }), reported(braces)]));

    expect(totals([full, unanswered])).toMatchObject({ complete: false, asExpected: false });
    expect(totals([full, wrongSeverity])).toMatchObject({ complete: true, asExpected: false });
  });
});

describe("scan times", () => {
  it("gives the median, fastest and slowest, whatever the order", () => {
    expect(summarizeTimes([900, 100, 1000])).toEqual({ runs: 3, median: 900, fastest: 100, slowest: 1000 });
    expect(summarizeTimes([400, 100, 200, 1000])).toEqual({ runs: 4, median: 300, fastest: 100, slowest: 1000 });
  });

  it("has nothing to say about no runs", () => {
    expect(summarizeTimes([])).toBeNull();
  });
});

describe("the results page", () => {
  const measurement = (scores = [scoreCase(project, scan([reported(minimist), reported(braces)]))]): Measurement => ({
    measuredAt: "2026-12-25T08:00:00.000Z",
    commit: "abc1234",
    machine: "Test CPU, 16 GB, Windows, Node 26",
    runsPerSize: 2,
    osv: { requests: 10, failed: 0 },
    scores,
    timings: [{ label: "npm-sample", packages: 54, findings: 23, first: [1000, 3000], repeat: [400, 600], leftOut: 0 }],
  });

  it("shows coverage, false positives and times with their counts", () => {
    const page = renderReport(measurement());

    expect(page).toContain("| Expected findings that were found (coverage) | 2 of 2 (100%) |");
    expect(page).toContain("| Findings that were not expected | 0 |");
    expect(page).toContain("| Advisories that must not be reported, but were | 0 of 1 |");
    expect(page).toContain("| npm-sample | 54 | 23 | First | 2 | 2.00 s | 1.00 s | 3.00 s |");
    expect(page).toContain("| npm-sample | 54 | 23 | Repeat | 2 | 0.50 s | 0.40 s | 0.60 s |");
    expect(page).not.toMatch(/accura/i);
  });

  it("gives no coverage when OSV didn't answer for everything", () => {
    const page = renderReport(measurement([scoreCase(project, scan([reported(minimist)], { status: "PARTIAL", unchecked: ["braces@3.0.2"] }))]));

    expect(page).toContain("**Incomplete run");
    expect(page).toContain("| Expected findings that were found (coverage) | Not measured |");
    expect(page).toContain("OSV gave no answer for braces@3.0.2");
    expect(page).not.toContain("%");
  });

  it("is incomplete when a timed run was left out", () => {
    const m = measurement();
    m.timings[0]!.leftOut = 1;

    expect(renderReport(m)).toContain("**Incomplete run");
  });

  it("lists every difference and never hides one", () => {
    const page = renderReport(measurement([scoreCase(project, scan([reported(minimist, { severity: "LOW" })]))]));

    expect(page).toContain("1 of 2 (50%)");
    expect(page).toContain("- `two`: missed braces@3.0.2 GHSA-bra");
    expect(page).toContain("- `two`: minimist@1.2.5 GHSA-min: severity LOW, expected CRITICAL");
  });
});
