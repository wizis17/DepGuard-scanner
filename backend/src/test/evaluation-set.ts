import { readdirSync, readFileSync } from "node:fs";
import type { FieldProblem } from "../http/invalid-input.js";
import { advisorySeverity, type SeverityLevel } from "../modules/matcher/severity.js";
import { createAdvisoryCache } from "../modules/osv/advisory-cache.js";
import { createOsvClient, OsvRecordSchema, type OsvRecord } from "../modules/osv/osv-client.js";
import type { SkippedEntry } from "../modules/parser/lockfile.js";
import { readScanFiles } from "../modules/scan-files/read-scan-files.js";
import { pathsTo } from "../modules/scans/dependency-paths.js";
import type { ScanRunStore } from "../modules/scans/scan-run-store.js";
import { createScanRunner } from "../modules/scans/scan-runner.js";
import { createMemoryAdvisoryStore } from "./memory-advisory-store.js";

/** The controlled test set of tracker 14.1 (`test-fixtures/evaluation`, guide §14). */
const SET = new URL("../../../test-fixtures/evaluation/", import.meta.url);

export interface EvaluationFinding {
  package: string;
  version: string;
  /** Counted by advisory id, as OSV does; aliases of each other are two findings. */
  advisory: string;
  severity: SeverityLevel;
  /** null when the advisory gives none. */
  fixedVersion: string | null;
  /** Package names from the project down to this package. */
  via: string[];
}

/** An advisory that must not be reported for this version. */
export interface NotAffected {
  package: string;
  version: string;
  advisory: string;
  reason: "fixed" | "withdrawn";
  source: string;
}

export interface ExpectedScan {
  kind: string;
  about: string;
  /** The day the expected findings were read from `source`. */
  sourceCheckedOn: string;
  packages: number;
  status: "COMPLETED" | "PARTIAL";
  findings: (EvaluationFinding & { source: string })[];
  notAffected: NotAffected[];
  skipped: SkippedEntry[];
}

export interface ExpectedRejection {
  kind: string;
  about: string;
  rejected: { field: string; mentions: string };
}

export interface EvaluationCase {
  name: string;
  lockfile: Buffer;
  manifest: Buffer;
  expected: ExpectedScan | ExpectedRejection;
}

export type EvaluationResult =
  | { rejected: FieldProblem[] }
  | {
      packages: number;
      status: string;
      /** By package, then advisory. */
      findings: EvaluationFinding[];
      skipped: SkippedEntry[];
      /** "name@version" of each package OSV gave no usable answer for. */
      unchecked: string[];
      /**
       * "name@version advisory" of each finding the matcher didn't confirm. The scan keeps those on
       * OSV's word (D36), so without this list a matcher mistake would look like a right answer.
       */
      unconfirmed: string[];
    };

const readJson = (path: string): unknown => JSON.parse(readFileSync(new URL(path, SET), "utf8"));

export function loadEvaluationCases(): EvaluationCase[] {
  return readdirSync(SET, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "osv")
    .map(({ name }) => ({
      name,
      lockfile: readFileSync(new URL(`${name}/package-lock.json`, SET)),
      manifest: readFileSync(new URL(`${name}/package.json`, SET)),
      expected: readJson(`${name}/expected.json`) as EvaluationCase["expected"],
    }));
}

/** One advisory exactly as OSV sent it when the set was saved. */
export const savedRecord = (id: string): OsvRecord => OsvRecordSchema.parse(readJson(`osv/records/${id}.json`));

/**
 * OSV's saved answers in place of the network (`npm run eval:save-osv`). Anything that wasn't
 * saved gets HTTP 404, so it ends "not checked" instead of looking clean. `without` leaves one
 * "name@version" out.
 */
export function savedOsvFetch(without?: string): typeof fetch {
  const { answers } = readJson("osv/answers.json") as { answers: Record<string, unknown[]> };
  return async (input, init) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/v1/querybatch") {
      const { queries } = JSON.parse(String(init?.body)) as { queries: { package: { name: string }; version: string }[] };
      const keys = queries.map((q) => `${q.package.name}@${q.version}`);
      if (keys.some((key) => key === without || !(key in answers))) return new Response(null, { status: 404 });
      return Response.json({ results: keys.map((key) => (answers[key]!.length > 0 ? { vulns: answers[key] } : {})) });
    }
    try {
      return Response.json(readJson(`osv/records/${pathname.slice(pathname.lastIndexOf("/") + 1)}.json`));
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}

/** One case through the real file checks, parser, OSV client, matcher and scan run. */
export async function runEvaluationCase(c: EvaluationCase, fetch: typeof globalThis.fetch): Promise<EvaluationResult> {
  const read = readScanFiles(
    { originalname: "package-lock.json", buffer: c.lockfile },
    { originalname: "package.json", buffer: c.manifest },
  );
  if (!read.ok) return { rejected: read.problems };
  const { dependencies, skipped } = read.parsed;

  // The lockfile path is the id: unique in one lockfile, and it leads back to the package.
  const byPath = new Map(dependencies.map((d) => [d.path, d]));
  const graph = new Map(dependencies.map((d) => [d.path, { key: d.path, name: d.name, version: d.version, requiredBy: d.requiredBy }]));
  let outcome: Parameters<ScanRunStore["finish"]>[1] | undefined;
  const store: ScanRunStore = {
    start: async () => ({ dependencies: dependencies.map((d) => ({ id: d.path, name: d.name, version: d.version })), skippedCount: skipped.length }),
    finish: async (_id, result) => void (outcome = result),
    fail: async (_id, message) => {
      throw new Error(`${c.name}: ${message}`);
    },
    requeueInterrupted: async () => [],
  };

  const osv = createOsvClient({ fetch });
  const advisories = createMemoryAdvisoryStore();
  const problems: unknown[] = [];
  const runner = createScanRunner({ store, osv, advisories: createAdvisoryCache({ osv, store: advisories }), logError: (e) => problems.push(e) });
  await runner.run(c.name);
  if (!outcome) throw problems[0] ?? new Error(`${c.name}: the scan didn't finish`);

  const records = new Map((await advisories.findMany(outcome.findings.map((f) => f.osvId))).map((a) => [a.osvId, a.record]));
  const findings = outcome.findings.map((f): EvaluationFinding => {
    const { name, version } = byPath.get(f.dependencyId)!;
    return {
      package: name,
      version,
      advisory: f.osvId,
      severity: advisorySeverity(records.get(f.osvId)!).level,
      fixedVersion: f.fixedVersion,
      via: pathsTo(f.dependencyId, graph, 1).paths[0]?.flatMap((step) => (step.kind === "package" ? [step.name] : [])) ?? [],
    };
  });
  const orderOf = (f: EvaluationFinding) => `${f.package} ${f.advisory}`;
  const nameOf = (path: string) => `${byPath.get(path)!.name}@${byPath.get(path)!.version}`;
  return {
    packages: dependencies.length,
    status: outcome.status,
    findings: findings.sort((a, b) => (orderOf(a) < orderOf(b) ? -1 : 1)),
    skipped,
    unchecked: outcome.unchecked.map((u) => nameOf(u.dependencyId)),
    unconfirmed: outcome.findings.filter((f) => f.affectedRange === null).map((f) => `${nameOf(f.dependencyId)} ${f.osvId}`),
  };
}
