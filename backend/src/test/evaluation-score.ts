import type { FieldProblem } from "../http/invalid-input.js";
import type { EvaluationCase, EvaluationFinding } from "./evaluation-set.js";

/** Counting for the evaluation measurements (tracker 14.2, guide §14). No network, no database. */

export interface ReportedFinding extends Omit<EvaluationFinding, "via"> {
  /** The matcher agreed with OSV; if not, the scan kept the finding on OSV's word (D36). */
  confirmed: boolean;
  /** The day the advisory was published (YYYY-MM-DD); a new advisory explains a finding nobody expected. */
  published: string | null;
}

export type ScanOutcome =
  | { rejected: FieldProblem[] }
  | {
      packages: number;
      status: string;
      findings: ReportedFinding[];
      /** "name@version" of each package OSV gave no usable answer for. */
      unchecked: string[];
    };

export interface CaseScore {
  name: string;
  /** A broken file: the right answer is to refuse it. */
  toRefuse: boolean;
  refused: boolean;
  expected: number;
  found: number;
  missed: string[];
  /** Packages OSV gave no answer for: their findings are unknown, not missed. */
  notMeasured: string[];
  mustNotReport: number;
  wronglyReported: string[];
  /** Every finding that isn't expected, the wrongly reported ones included. */
  unexpected: string[];
  /** Anything else that isn't as expected (severity, fixed version, status, …). */
  differences: string[];
}

export interface Totals {
  expected: number;
  found: number;
  mustNotReport: number;
  wronglyReported: number;
  unexpected: number;
  toRefuse: number;
  refused: number;
  /** OSV answered for every package. */
  complete: boolean;
  /** Complete, and nothing differs from the expected answers. */
  asExpected: boolean;
}

export interface Timing {
  label: string;
  packages: number;
  findings: number;
  /** Milliseconds per run; a first scan fetches every advisory record, a repeat scan uses the kept ones. */
  first: number[];
  repeat: number[];
  /** Runs not counted because OSV gave no answer for some package. */
  leftOut: number;
}

export interface Measurement {
  measuredAt: string;
  commit: string;
  machine: string;
  runsPerSize: number;
  /** Failed requests are tried again by the OSV client, which makes a scan slower. */
  osv: { requests: number; failed: number };
  scores: CaseScore[];
  timings: Timing[];
}

type Line = { package: string; version: string; advisory: string };
const packageOf = (line: Line) => `${line.package}@${line.version}`;
const keyOf = (line: Line) => `${packageOf(line)} ${line.advisory}`;

export function scoreCase({ name, expected }: Pick<EvaluationCase, "name" | "expected">, outcome: ScanOutcome): CaseScore {
  const score: CaseScore = {
    name,
    toRefuse: "rejected" in expected,
    refused: false,
    expected: 0,
    found: 0,
    missed: [],
    notMeasured: [],
    mustNotReport: 0,
    wronglyReported: [],
    unexpected: [],
    differences: [],
  };
  const said = "rejected" in outcome ? outcome.rejected.map((p) => p.message).join(" ") : "";

  if ("rejected" in expected) {
    const { field, mentions } = expected.rejected;
    if (!("rejected" in outcome)) score.differences.push("scanned instead of refused");
    else if (outcome.rejected.some((p) => p.field === field && p.message.includes(mentions))) score.refused = true;
    else score.differences.push(`refused, but not for the expected reason: ${said}`);
    return score;
  }

  score.expected = expected.findings.length;
  score.mustNotReport = expected.notAffected.length;
  if ("rejected" in outcome) {
    score.missed = expected.findings.map(keyOf);
    score.differences.push(`refused: ${said}`);
    return score;
  }

  score.notMeasured = outcome.unchecked;
  if (outcome.packages !== expected.packages) score.differences.push(`${outcome.packages} packages read, expected ${expected.packages}`);
  // A package without an answer makes the scan PARTIAL by itself; that is already in notMeasured.
  if (outcome.status !== expected.status && outcome.unchecked.length === 0) {
    score.differences.push(`status ${outcome.status}, expected ${expected.status}`);
  }

  const reported = new Map(outcome.findings.map((f) => [keyOf(f), f]));
  for (const want of expected.findings) {
    const key = keyOf(want);
    const got = reported.get(key);
    if (!got) {
      if (!outcome.unchecked.includes(packageOf(want))) score.missed.push(key);
      continue;
    }
    score.found++;
    if (got.severity !== want.severity) score.differences.push(`${key}: severity ${got.severity}, expected ${want.severity}`);
    if (got.fixedVersion !== want.fixedVersion) {
      score.differences.push(`${key}: fixed version ${got.fixedVersion ?? "none"}, expected ${want.fixedVersion ?? "none"}`);
    }
    if (!got.confirmed) score.differences.push(`${key}: not confirmed by the matcher`);
  }

  const wanted = new Set(expected.findings.map(keyOf));
  for (const [key, { published }] of reported) {
    if (!wanted.has(key)) score.unexpected.push(`${key} (published ${published ?? "on an unknown date"})`);
  }
  score.wronglyReported = expected.notAffected.map(keyOf).filter((key) => reported.has(key));
  return score;
}

export function totals(scores: CaseScore[]): Totals {
  const sum = (count: (score: CaseScore) => number) => scores.reduce((total, score) => total + count(score), 0);
  const complete = sum((s) => s.notMeasured.length) === 0;
  return {
    expected: sum((s) => s.expected),
    found: sum((s) => s.found),
    mustNotReport: sum((s) => s.mustNotReport),
    wronglyReported: sum((s) => s.wronglyReported.length),
    unexpected: sum((s) => s.unexpected.length),
    toRefuse: sum((s) => (s.toRefuse ? 1 : 0)),
    refused: sum((s) => (s.refused ? 1 : 0)),
    complete,
    asExpected: complete && sum((s) => s.missed.length + s.unexpected.length + s.differences.length) === 0,
  };
}

export function summarizeTimes(ms: number[]): { runs: number; median: number; fastest: number; slowest: number } | null {
  if (ms.length === 0) return null;
  const sorted = [...ms].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const median = Number.isInteger(middle) ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[Math.floor(middle)]!;
  return { runs: sorted.length, median, fastest: sorted[0]!, slowest: sorted.at(-1)! };
}

/** A run is complete when OSV answered for every package, in the timed runs too. */
export const isComplete = (m: Measurement) => totals(m.scores).complete && m.timings.every((t) => t.leftOut === 0);

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

export function renderReport(m: Measurement): string {
  const sum = totals(m.scores);
  const coverage = sum.complete ? `${sum.found} of ${sum.expected} (${Math.round((sum.found / sum.expected) * 100)}%)` : "Not measured";
  const differences = m.scores.flatMap((s) =>
    [
      ...s.missed.map((line) => `missed ${line}`),
      ...s.unexpected.map((line) => `not expected: ${line}`),
      ...s.notMeasured.map((line) => `OSV gave no answer for ${line}`),
      ...s.differences,
    ].map((line) => `- \`${s.name}\`: ${line}`),
  );
  const timeRow = (t: Timing, kind: string, ms: number[]) => {
    const times = summarizeTimes(ms);
    const cells = times ? [times.runs, seconds(times.median), seconds(times.fastest), seconds(times.slowest)] : [0, "–", "–", "–"];
    return `| ${[t.label, t.packages, t.findings, kind, ...cells].join(" | ")} |`;
  };
  const leftOut = m.timings.reduce((total, t) => total + t.leftOut, 0);

  return [
    `# Evaluation measurements, ${m.measuredAt.slice(0, 10)}`,
    "",
    "Made by `npm run eval:measure` (tracker 14.2, guide §14). Don't edit the numbers by hand: run it again. The raw data is in the `.json` file with the same name.",
    "",
    ...(isComplete(m)
      ? []
      : ["**Incomplete run: OSV didn't answer for every package. Don't use these numbers in the thesis; run it again.**", ""]),
    "| | |",
    "| --- | --- |",
    `| Measured | ${m.measuredAt} |`,
    `| DepGuard version | ${m.commit} |`,
    `| Machine | ${m.machine} |`,
    `| Advisory data | Live OSV (api.osv.dev): ${m.osv.requests} requests, ${m.osv.failed} failed (DepGuard tries up to 3 times) |`,
    "| Database | Local PostgreSQL test database in Docker |",
    "",
    "## Detection",
    "",
    "| Measure | Result |",
    "| --- | --- |",
    `| Expected findings that were found (coverage) | ${coverage} |`,
    `| Findings that were not expected | ${sum.unexpected} |`,
    `| Advisories that must not be reported, but were | ${sum.wronglyReported} of ${sum.mustNotReport} |`,
    `| Broken files refused for the right reason | ${sum.refused} of ${sum.toRefuse} |`,
    "",
    "| Project | Expected | Found | Not expected | As expected |",
    "| --- | --- | --- | --- | --- |",
    ...m.scores.map((s) =>
      s.toRefuse
        ? `| \`${s.name}\` | Refused | ${s.refused ? "Refused" : "–"} | – | ${s.refused ? "Yes" : "No"} |`
        : `| \`${s.name}\` | ${s.expected} | ${s.found} | ${s.unexpected.length} | ${totals([s]).asExpected ? "Yes" : "No"} |`,
    ),
    "",
    "### Differences from the expected answers",
    "",
    ...(differences.length > 0
      ? [...differences, "", "Open each advisory before deciding: OSV's data may have changed since the answers were written, or DepGuard may be wrong."]
      : ["None."]),
    "",
    "## Scan time",
    "",
    "| Lockfile | Packages | Findings | Scan | Runs | Median | Fastest | Slowest |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...m.timings.flatMap((t) => [timeRow(t, "First", t.first), timeRow(t, "Repeat", t.repeat)]),
    "",
    `Runs left out because OSV gave no answer for some package: ${leftOut}.`,
    "",
    "## How it was measured",
    "",
    "- **Coverage** = expected findings found ÷ expected findings. A finding is one (package, version, advisory). Severity and fixed version are compared too, and listed above when they differ.",
    "- **Expected answers** were written from GitHub's advisory database before the run, never from DepGuard (`test-fixtures/evaluation/README.md`).",
    "- **Scan time** runs from reading the two files to the finished scan in the database, one scan at a time. A *first* scan fetches every advisory record from OSV; a *repeat* scan uses the records already kept in the database. The sizes take turns, after the detection scans, so the program and the connection to OSV are already warmed up.",
    "",
    "## Limits",
    "",
    "- The set is small and hand-picked, so these are counts for this set, not a general score for every npm project.",
    "- OSV's npm data comes from GitHub: this shows that DepGuard reads and matches published advisories, not that every vulnerability is published.",
    "- Times depend on this machine, its internet connection and OSV at that moment. The upload itself and the page's 2-second refresh aren't included.",
    "",
  ].join("\n");
}
