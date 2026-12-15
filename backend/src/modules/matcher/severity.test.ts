import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OsvRecordSchema, type OsvRecord } from "../osv/osv-client.js";
import { advisorySeverity, severityFromScore } from "./severity.js";

const real = (id: string): OsvRecord =>
  OsvRecordSchema.parse(JSON.parse(readFileSync(new URL(`../../../../test-fixtures/osv-records/${id}.json`, import.meta.url), "utf8")));

const made = (extra: Record<string, unknown>): OsvRecord => ({ id: "TEST-1", modified: "2026-01-01T00:00:00Z", ...extra });
const label = (severity: unknown) => ({ database_specific: { severity } });

const V3_CRITICAL = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"; // 9.8
const V3_MEDIUM = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"; // 6.1
const V4 = "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N";

describe("an advisory's severity", () => {
  describe("GitHub's reviewed label comes first", () => {
    it("uses the label, and keeps the CVSS vector and its score for display (lodash, GHSA-35jh-r3h4-6jhm)", () => {
      expect(advisorySeverity(real("GHSA-35jh-r3h4-6jhm"))).toEqual({
        level: "HIGH",
        source: "github",
        cvssVector: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H",
        cvssScore: 7.2,
      });
    });

    it("uses the label when the advisory has no CVSS vector (next, GHSA-c59h-r6p8-q9wc)", () => {
      expect(advisorySeverity(real("GHSA-c59h-r6p8-q9wc"))).toEqual({ level: "LOW", source: "github", cvssVector: null, cvssScore: null });
    });

    it("shows GitHub's MODERATE as MEDIUM", () => {
      expect(advisorySeverity(made(label("MODERATE"))).level).toBe("MEDIUM");
    });

    it.each(["CRITICAL", "HIGH", "MEDIUM", "LOW"])("keeps %s", (level) => {
      expect(advisorySeverity(made(label(level))).level).toBe(level);
    });

    it("keeps the label even when the CVSS score would put it in another group", () => {
      // GitHub may have reviewed it differently, and its label is what npm audit shows.
      expect(advisorySeverity(made({ ...label("LOW"), severity: [{ type: "CVSS_V3", score: V3_CRITICAL }] }))).toMatchObject({
        level: "LOW",
        source: "github",
        cvssScore: 9.8,
      });
    });
  });

  describe("without a label, the CVSS 3 score", () => {
    it("groups the computed score", () => {
      expect(advisorySeverity(made({ severity: [{ type: "CVSS_V3", score: V3_CRITICAL }] }))).toEqual({
        level: "CRITICAL",
        source: "cvss",
        cvssVector: V3_CRITICAL,
        cvssScore: 9.8,
      });
      expect(advisorySeverity(made({ severity: [{ type: "CVSS_V3", score: V3_MEDIUM }] })).level).toBe("MEDIUM");
    });

    it("ignores a label it doesn't know and falls back to the score", () => {
      expect(advisorySeverity(made({ ...label("SEVERE"), severity: [{ type: "CVSS_V3", score: V3_MEDIUM }] }))).toMatchObject({
        level: "MEDIUM",
        source: "cvss",
      });
      expect(advisorySeverity(made({ database_specific: "HIGH", severity: [{ type: "CVSS_V3", score: V3_MEDIUM }] })).source).toBe("cvss");
    });

    it("isn't fooled by a label that names a built-in property of JavaScript objects", () => {
      for (const odd of ["constructor", "toString", "__proto__"]) {
        expect(advisorySeverity(made({ ...label(odd), severity: [{ type: "CVSS_V3", score: V3_MEDIUM }] })), odd).toMatchObject({
          level: "MEDIUM",
          source: "cvss",
        });
      }
    });

    it("prefers the CVSS 3 vector for display when the advisory gives a CVSS 4 one too", () => {
      expect(
        advisorySeverity(made({ severity: [{ type: "CVSS_V4", score: V4 }, { type: "CVSS_V3", score: V3_CRITICAL }] })),
      ).toMatchObject({ cvssVector: V3_CRITICAL, cvssScore: 9.8 });
    });
  });

  describe("otherwise Unknown, never a guess", () => {
    it("is Unknown when the advisory gives no severity at all (MAL-2025-20690)", () => {
      expect(advisorySeverity(real("MAL-2025-20690"))).toEqual({ level: "UNKNOWN", source: "none", cvssVector: null, cvssScore: null });
    });

    it("is Unknown with only a CVSS 4 vector, which DepGuard doesn't score, but keeps the vector", () => {
      expect(advisorySeverity(made({ severity: [{ type: "CVSS_V4", score: V4 }] }))).toEqual({
        level: "UNKNOWN",
        source: "none",
        cvssVector: V4,
        cvssScore: null,
      });
    });

    it("is Unknown when the CVSS 3 vector can't be read", () => {
      expect(advisorySeverity(made({ severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N" }] }))).toEqual({
        level: "UNKNOWN",
        source: "none",
        cvssVector: "CVSS:3.1/AV:N",
        cvssScore: null,
      });
    });
  });
});

describe("severity group for a CVSS score (FIRST's qualitative scale)", () => {
  it.each([
    [10, "CRITICAL"],
    [9.0, "CRITICAL"],
    [8.9, "HIGH"],
    [7.0, "HIGH"],
    [6.9, "MEDIUM"],
    [4.0, "MEDIUM"],
    [3.9, "LOW"],
    [0.1, "LOW"],
    // FIRST calls 0.0 "None"; DepGuard has no such group, and it is still a published advisory.
    [0, "LOW"],
  ])("%d → %s", (score, level) => {
    expect(severityFromScore(score)).toBe(level);
  });
});
