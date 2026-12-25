import { describe, expect, it } from "vitest";
import { matchAdvisory } from "../modules/matcher/match-advisory.js";
import { loadEvaluationCases, runEvaluationCase, savedOsvFetch, savedRecord } from "./evaluation-set.js";

/**
 * The controlled test set (tracker 14.1, guide §14) through DepGuard's real parser, OSV client,
 * matcher and scan run; only the network is replaced, by OSV's saved answers. The expected
 * answers come from GitHub's advisory database, never from DepGuard.
 */
const cases = loadEvaluationCases();
const accepted = cases.flatMap((c) => ("rejected" in c.expected ? [] : [{ ...c, expected: c.expected }]));
const broken = cases.flatMap((c) => ("rejected" in c.expected ? [{ ...c, expected: c.expected }] : []));
const notAffected = accepted.flatMap((c) => c.expected.notAffected.map((line) => ({ ...line, name: c.name, case: c })));

const byAdvisory = (a: { package: string; advisory: string }, b: { package: string; advisory: string }) =>
  `${a.package} ${a.advisory}` < `${b.package} ${b.advisory}` ? -1 : 1;

describe("controlled test set (tracker 14.1)", () => {
  it("covers the guide's six kinds", () => {
    const kinds = new Set(cases.map((c) => c.expected.kind));
    for (const kind of ["vulnerable", "patched", "multiple", "transitive", "malformed", "incomplete", "no-match"]) expect(kinds).toContain(kind);
  });

  it.each(accepted)("$name: finds exactly the expected advisories", async (c) => {
    const result = await runEvaluationCase(c, savedOsvFetch());

    expect(result).toEqual({
      packages: c.expected.packages,
      status: c.expected.status,
      findings: c.expected.findings.map(({ source: _source, ...finding }) => finding).sort(byAdvisory),
      skipped: c.expected.skipped,
      unchecked: [],
      unconfirmed: [],
    });
  });

  it.each(broken)("$name: refuses the file and says why", async (c) => {
    const result = await runEvaluationCase(c, savedOsvFetch());

    expect(result).toEqual({ rejected: [{ field: c.expected.rejected.field, message: expect.stringContaining(c.expected.rejected.mentions) }] });
  });

  // OSV doesn't list these advisories for the installed version, so the scan alone would never
  // ask the matcher about them; here it is asked directly.
  it.each(notAffected)("$name: $package $version is not affected by $advisory ($reason)", (line) => {
    const lockfile = JSON.parse(line.case.lockfile.toString("utf8")) as { packages: Record<string, { version?: string }> };
    const record = savedRecord(line.advisory);
    // A typing mistake in expected.json must fail here, not pass as "not affected".
    expect(lockfile.packages[`node_modules/${line.package}`]?.version).toBe(line.version);
    expect(record.affected?.map((entry) => (entry.package as { name: string }).name)).toContain(line.package);
    expect(record.withdrawn !== undefined).toBe(line.reason === "withdrawn");

    expect(matchAdvisory(record, { name: line.package, version: line.version })).toEqual({ status: "not-affected" });
  });

  it("a package without a saved answer is not checked, never clean", async () => {
    const patched = cases.find((c) => c.name === "patched")!;

    const result = await runEvaluationCase(patched, savedOsvFetch("minimist@1.2.8"));

    expect(result).toMatchObject({ status: "PARTIAL", findings: [] });
    expect("unchecked" in result && result.unchecked).toContain("minimist@1.2.8");
  });
});
