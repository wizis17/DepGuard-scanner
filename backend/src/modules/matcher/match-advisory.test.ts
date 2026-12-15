import { readFileSync } from "node:fs";
import semver from "semver";
import { describe, expect, it } from "vitest";
import { OsvRecordSchema, type OsvRecord } from "../osv/osv-client.js";
import { matchAdvisory } from "./match-advisory.js";

/** A real record from OSV, saved in test-fixtures/osv-records (see the README there). */
const real = (id: string): OsvRecord =>
  OsvRecordSchema.parse(JSON.parse(readFileSync(new URL(`../../../../test-fixtures/osv-records/${id}.json`, import.meta.url), "utf8")));

/** A made-up record with the given affected entries, for cases no real record shows. */
const made = (affected: unknown[], extra: Partial<OsvRecord> = {}): OsvRecord => ({
  id: "TEST-1",
  modified: "2026-01-01T00:00:00Z",
  affected: affected as OsvRecord["affected"],
  ...extra,
});
const npm = (name: string, ranges?: unknown[], versions?: string[]) => ({ package: { ecosystem: "npm", name }, ranges, versions });
const semverRange = (...events: Record<string, string>[]) => ({ type: "SEMVER", events });

const check = (record: OsvRecord, name: string, version: string) => matchAdvisory(record, { name, version });
/** One matching range and the version that fixes it (null: the advisory gives none). */
const affected = (range: string, fixedVersion: string | null) => ({ status: "affected", ranges: [range], fixedVersion });
const notAffected = { status: "not-affected" };

describe("matching an installed version against an OSV advisory", () => {
  describe("introduced … fixed (lodash, GHSA-35jh-r3h4-6jhm)", () => {
    const lodash = real("GHSA-35jh-r3h4-6jhm");

    it("matches a version below the fix and says which range it falls in", () => {
      expect(check(lodash, "lodash", "4.17.20")).toEqual(affected("<4.17.21", "4.17.21"));
      expect(check(lodash, "lodash", "1.0.0")).toEqual(affected("<4.17.21", "4.17.21"));
    });

    it("doesn't match the fixed version itself or anything after it", () => {
      expect(check(lodash, "lodash", "4.17.21")).toEqual(notAffected);
      expect(check(lodash, "lodash", "5.0.0")).toEqual(notAffected);
    });

    it("reads only the entry for the installed package, not the other packages the advisory lists", () => {
      // The same record says lodash.template is affected up to and including 4.5.0, with no fix.
      expect(check(lodash, "lodash.template", "4.5.0")).toEqual(affected("<=4.5.0", null));
      expect(check(lodash, "lodash.template", "4.17.20")).toEqual(notAffected);
      expect(check(lodash, "lodash-es", "4.17.21")).toEqual(notAffected);
      expect(check(lodash, "underscore", "1.0.0")).toEqual(notAffected);
    });

    it("ignores entries for other ecosystems, even under the same name", () => {
      // lodash-rails is listed for RubyGems only.
      expect(check(lodash, "lodash-rails", "4.17.20")).toEqual(notAffected);
      const moment = real("GHSA-8hfj-j24r-96c4"); // also lists NuGet's "Moment.js"
      expect(check(moment, "moment", "2.29.1")).toEqual(affected("<2.29.2", "2.29.2"));
      expect(check(moment, "Moment.js", "2.29.1")).toEqual(notAffected);
    });
  });

  describe("introduced … last_affected (colors, GHSA-5rqg-jm4f-cqx7)", () => {
    const colors = real("GHSA-5rqg-jm4f-cqx7");

    it("matches from the introduced version up to and including the last affected one", () => {
      expect(check(colors, "colors", "1.4.1")).toEqual(affected(">=1.4.1 <=1.4.2", null));
      expect(check(colors, "colors", "1.4.2")).toEqual(affected(">=1.4.1 <=1.4.2", null));
    });

    it("doesn't match just before the introduced version or just after the last affected one", () => {
      expect(check(colors, "colors", "1.4.0")).toEqual(notAffected);
      expect(check(colors, "colors", "1.4.3")).toEqual(notAffected);
    });

    it("matches a version the advisory lists by name, outside any range", () => {
      expect(check(colors, "colors", "1.4.44-liberty-2")).toEqual(affected("1.4.44-liberty-2", null));
    });
  });

  it("matches only the listed version when an advisory gives a list and no range (flatmap-stream, GHSA-9x64-5r7x-2q53)", () => {
    const flatmap = real("GHSA-9x64-5r7x-2q53");
    expect(check(flatmap, "flatmap-stream", "0.1.1")).toEqual(affected("0.1.1", null));
    expect(check(flatmap, "flatmap-stream", "0.1.2")).toEqual(notAffected);
    expect(check(flatmap, "flatmap-stream", "0.1.0")).toEqual(notAffected);
  });

  it("matches every version when nothing has fixed it (malicious flatmap-stream, MAL-2025-20690)", () => {
    const malware = real("MAL-2025-20690");
    expect(check(malware, "flatmap-stream", "0.0.1")).toEqual(affected("*", null));
    expect(check(malware, "flatmap-stream", "99.0.0")).toEqual(affected("*", null));
  });

  describe("pre-release versions", () => {
    it("orders pre-releases by SemVer, where npm's own range check would skip them (next, GHSA-c59h-r6p8-q9wc)", () => {
      const next = real("GHSA-c59h-r6p8-q9wc"); // introduced 0.9.9, fixed 13.4.20-canary.13
      expect(check(next, "next", "13.4.20-canary.12")).toEqual(affected(">=0.9.9 <13.4.20-canary.13", "13.4.20-canary.13"));
      expect(check(next, "next", "13.4.20-canary.13")).toEqual(notAffected);
      expect(check(next, "next", "13.4.20")).toEqual(notAffected);
      // A canary of an earlier version sorts before the fix, so it's affected. semver.satisfies would
      // say no here, because it leaves out pre-releases of other versions.
      expect(semver.satisfies("13.4.19-canary.1", ">=0.9.9 <13.4.20-canary.13")).toBe(false);
      expect(check(next, "next", "13.4.19-canary.1")).toEqual(affected(">=0.9.9 <13.4.20-canary.13", "13.4.20-canary.13"));
    });

    it("checks every entry for the package when an advisory has more than one (@babel/traverse, GHSA-67hx-6x53-jw92)", () => {
      const babel = real("GHSA-67hx-6x53-jw92"); // <7.23.2, and >=8.0.0-alpha.0 <8.0.0-alpha.4
      expect(check(babel, "@babel/traverse", "7.23.1")).toEqual(affected("<7.23.2", "7.23.2"));
      expect(check(babel, "@babel/traverse", "7.23.2")).toEqual(notAffected);
      expect(check(babel, "@babel/traverse", "8.0.0-alpha.3")).toEqual(affected(">=8.0.0-alpha.0 <8.0.0-alpha.4", "8.0.0-alpha.4"));
      expect(check(babel, "@babel/traverse", "8.0.0-alpha.4")).toEqual(notAffected);
      expect(check(babel, "@babel/traverse", "8.0.0")).toEqual(notAffected);
      // The old babel-traverse package has no fix; the scoped one isn't confused with it.
      expect(check(babel, "babel-traverse", "6.26.0")).toEqual(affected("*", null));
    });
  });

  describe("how the ranges are written", () => {
    it("sorts the events itself, since OSV doesn't promise they're in order", () => {
      const record = made([npm("pkg", [semverRange({ fixed: "2.0.0" }, { introduced: "1.0.0" })])]);
      expect(check(record, "pkg", "1.5.0")).toEqual(affected(">=1.0.0 <2.0.0", "2.0.0"));
      expect(check(record, "pkg", "0.9.0")).toEqual(notAffected);
      expect(check(record, "pkg", "2.0.0")).toEqual(notAffected);
    });

    it("handles several affected spans in one range and reports the one the version is in", () => {
      const record = made([
        npm("pkg", [semverRange({ introduced: "0" }, { fixed: "1.2.0" }, { introduced: "2.0.0" }, { fixed: "2.1.0" })]),
      ]);
      expect(check(record, "pkg", "1.1.9")).toEqual(affected("<1.2.0", "1.2.0"));
      expect(check(record, "pkg", "1.5.0")).toEqual(notAffected);
      expect(check(record, "pkg", "2.0.5")).toEqual(affected(">=2.0.0 <2.1.0", "2.1.0"));
      expect(check(record, "pkg", "2.1.0")).toEqual(notAffected);
    });

    it("reads ECOSYSTEM ranges for npm like SEMVER ones, and reports a span given both ways once", () => {
      const record = made([
        npm("pkg", [semverRange({ introduced: "0" }, { fixed: "3.0.0" }), { type: "ECOSYSTEM", events: [{ introduced: "0" }, { fixed: "3.0.0" }] }]),
      ]);
      expect(check(record, "pkg", "2.0.0")).toEqual(affected("<3.0.0", "3.0.0"));
    });

    it("ignores GIT ranges, which are commit hashes rather than versions", () => {
      const record = made([npm("pkg", [{ type: "GIT", repo: "https://example.test/x", events: [{ introduced: "0" }, { fixed: "abc123" }] }])]);
      expect(check(record, "pkg", "1.0.0")).toEqual(notAffected);
    });

    it("reports every range text in a form npm itself accepts", () => {
      const texts = [
        ...(check(real("GHSA-c59h-r6p8-q9wc"), "next", "13.0.0") as { ranges: string[] }).ranges,
        ...(check(real("GHSA-5rqg-jm4f-cqx7"), "colors", "1.4.1") as { ranges: string[] }).ranges,
        ...(check(real("MAL-2025-20690"), "flatmap-stream", "1.0.0") as { ranges: string[] }).ranges,
        ...(check(real("GHSA-9x64-5r7x-2q53"), "flatmap-stream", "0.1.1") as { ranges: string[] }).ranges,
      ];
      expect(texts).toHaveLength(4);
      for (const text of texts) expect(semver.validRange(text), text).not.toBeNull();
    });
  });

  describe("the fixed version (tracker 10.2)", () => {
    it("is the fix of the range the installed version is in, not of another range", () => {
      const babel = real("GHSA-67hx-6x53-jw92");
      expect(check(babel, "@babel/traverse", "7.0.0")).toMatchObject({ fixedVersion: "7.23.2" });
      expect(check(babel, "@babel/traverse", "8.0.0-alpha.1")).toMatchObject({ fixedVersion: "8.0.0-alpha.4" });
    });

    it("is the highest fix when the version is in two overlapping ranges, so the upgrade leaves both", () => {
      const record = made([
        npm("pkg", [semverRange({ introduced: "0" }, { fixed: "2.0.0" })]),
        npm("pkg", [semverRange({ introduced: "1.0.0" }, { fixed: "3.0.0-beta.1" })]),
      ]);
      expect(check(record, "pkg", "1.5.0")).toEqual({ status: "affected", ranges: ["<2.0.0", ">=1.0.0 <3.0.0-beta.1"], fixedVersion: "3.0.0-beta.1" });
    });

    it("is not given when one of the ranges the version is in has no fix", () => {
      const record = made([npm("pkg", [semverRange({ introduced: "0" }, { fixed: "2.0.0" }), semverRange({ introduced: "1.0.0" })])]);
      expect(check(record, "pkg", "1.5.0")).toMatchObject({ status: "affected", fixedVersion: null });
    });

    it("comes from the range when the version is also listed by name", () => {
      // As in ua-parser-js's GHSA-pjwm-rvh2-c87w: a range with a fix plus a list of the hijacked versions.
      const record = made([npm("pkg", [semverRange({ introduced: "0.7.29" }, { fixed: "0.7.30" })], ["0.7.29"])]);
      expect(check(record, "pkg", "0.7.29")).toEqual({ status: "affected", ranges: ["0.7.29", ">=0.7.29 <0.7.30"], fixedVersion: "0.7.30" });
    });
  });

  describe("boundaries (tracker 10.3)", () => {
    const lodash = real("GHSA-35jh-r3h4-6jhm"); // lodash: introduced 0, fixed 4.17.21

    it("counts a pre-release of the fixed version as still affected, since it comes before the release", () => {
      expect(check(lodash, "lodash", "4.17.21-rc.1")).toEqual(affected("<4.17.21", "4.17.21"));
    });

    it("ignores build metadata, as SemVer says, on both sides of the fix", () => {
      expect(check(lodash, "lodash", "4.17.20+build.7")).toEqual(affected("<4.17.21", "4.17.21"));
      expect(check(lodash, "lodash", "4.17.21+build.7")).toEqual(notAffected);
    });

    it("doesn't count a pre-release of the introduced version, since it comes before it", () => {
      const next = real("GHSA-c59h-r6p8-q9wc"); // introduced 0.9.9
      expect(check(next, "next", "0.9.9-beta.1")).toEqual(notAffected);
      expect(check(next, "next", "0.9.9")).toEqual(affected(">=0.9.9 <13.4.20-canary.13", "13.4.20-canary.13"));
    });

    it("reads a shortened version in an advisory (13.0) as OSV does, with the missing parts as zeros (next, GHSA-3h52-269p-cp9r)", () => {
      // GitHub published this ECOSYSTEM range as "introduced 13.0"; OSV lists the advisory for
      // next 13.4.20-canary.12, so it reads 13.0 as 13.0.0 (checked against api.osv.dev, 2026-12-15).
      const next = real("GHSA-3h52-269p-cp9r");
      expect(check(next, "next", "13.4.20-canary.12")).toEqual(affected(">=13.0.0 <14.2.30", "14.2.30"));
      expect(check(next, "next", "13.0.0")).toEqual(affected(">=13.0.0 <14.2.30", "14.2.30"));
      expect(check(next, "next", "12.3.4")).toEqual(notAffected);
      expect(check(next, "next", "14.2.30")).toEqual(notAffected);
      expect(check(next, "next", "15.1.0")).toEqual(affected(">=15.0.0 <15.2.2", "15.2.2"));
      const major = made([npm("pkg", [{ type: "ECOSYSTEM", events: [{ introduced: "2" }, { fixed: "3" }] }])]);
      expect(check(major, "pkg", "2.5.0")).toEqual(affected(">=2.0.0 <3.0.0", "3.0.0"));
    });

    it("reads an introduced and a fixed event on the same version as an empty range, in either order", () => {
      for (const events of [[{ introduced: "1.0.0" }, { fixed: "1.0.0" }], [{ fixed: "1.0.0" }, { introduced: "1.0.0" }]]) {
        expect(check(made([npm("pkg", [semverRange(...events)])]), "pkg", "1.0.0"), JSON.stringify(events)).toEqual(notAffected);
      }
    });

    it("reads introduced and last_affected on the same version as exactly that version, in either order", () => {
      for (const events of [[{ introduced: "1.0.0" }, { last_affected: "1.0.0" }], [{ last_affected: "1.0.0" }, { introduced: "1.0.0" }]]) {
        const record = made([npm("pkg", [semverRange(...events)])]);
        expect(check(record, "pkg", "1.0.0"), JSON.stringify(events)).toEqual(affected(">=1.0.0 <=1.0.0", null));
        expect(check(record, "pkg", "1.0.1"), JSON.stringify(events)).toEqual(notAffected);
      }
    });

    it("puts introduced 0 before every version even when the advisory lists it last", () => {
      const record = made([npm("pkg", [semverRange({ fixed: "2.0.0" }, { introduced: "0" })])]);
      expect(check(record, "pkg", "1.0.0")).toEqual(affected("<2.0.0", "2.0.0"));
      expect(check(record, "pkg", "2.5.0")).toEqual(notAffected);
    });

    it("starts the span at the first introduced when two come before a fix", () => {
      const record = made([npm("pkg", [semverRange({ introduced: "1.0.0" }, { introduced: "2.0.0" }, { fixed: "3.0.0" })])]);
      expect(check(record, "pkg", "2.5.0")).toEqual(affected(">=1.0.0 <3.0.0", "3.0.0"));
      expect(check(record, "pkg", "0.9.0")).toEqual(notAffected);
    });

    it("ignores a fix that comes before anything was introduced", () => {
      const record = made([npm("pkg", [semverRange({ fixed: "1.0.0" }, { introduced: "2.0.0" }, { fixed: "3.0.0" })])]);
      expect(check(record, "pkg", "0.5.0")).toEqual(notAffected);
      expect(check(record, "pkg", "1.5.0")).toEqual(notAffected);
      expect(check(record, "pkg", "2.5.0")).toEqual(affected(">=2.0.0 <3.0.0", "3.0.0"));
    });
  });

  describe("advisories that don't apply", () => {
    it("never matches a withdrawn advisory", () => {
      const record = made([npm("pkg", [semverRange({ introduced: "0" })])], { withdrawn: "2026-02-01T00:00:00Z" });
      expect(check(record, "pkg", "1.0.0")).toEqual(notAffected);
    });

    it("doesn't match an entry that gives neither ranges nor versions (the OSV spec implies nothing for it)", () => {
      expect(check(made([npm("pkg")]), "pkg", "1.0.0")).toEqual(notAffected);
      expect(check(made([]), "pkg", "1.0.0")).toEqual(notAffected);
      expect(check({ id: "TEST-1", modified: "2026-01-01T00:00:00Z" }, "pkg", "1.0.0")).toEqual(notAffected);
    });
  });

  describe("when the answer can't be worked out", () => {
    it("says so when the installed version isn't a SemVer version", () => {
      const record = made([npm("pkg", [semverRange({ introduced: "0" }, { fixed: "2.0.0" })])]);
      expect(check(record, "pkg", "1.2")).toEqual({ status: "cannot-tell", reason: 'Installed version "1.2" isn\'t a SemVer version' });
    });

    it("still matches a listed version that isn't SemVer", () => {
      const record = made([npm("pkg", [semverRange({ introduced: "0" }, { fixed: "2.0.0" })], ["1.2"])]);
      expect(check(record, "pkg", "1.2")).toEqual(affected("1.2", null));
    });

    it("says so when the advisory's range has a version that isn't SemVer", () => {
      const record = made([npm("pkg", [semverRange({ introduced: "1.0.x" }, { fixed: "2.0.0" })])]);
      expect(check(record, "pkg", "1.5.0")).toEqual({
        status: "cannot-tell",
        reason: 'Advisory TEST-1 gives a range for pkg with "1.0.x", which isn\'t a SemVer version',
      });
    });

    it("says so for limit events, which npm advisories aren't meant to use", () => {
      const record = made([npm("pkg", [semverRange({ introduced: "0" }, { limit: "2.0.0" })])]);
      expect(check(record, "pkg", "1.0.0")).toEqual({
        status: "cannot-tell",
        reason: "Advisory TEST-1 gives a range for pkg that DepGuard can't read",
      });
    });

    it("says so when the entry for the package isn't in the shape the OSV spec describes", () => {
      for (const entry of [
        npm("pkg", [{ type: "SEMVER", events: "0" }]),
        npm("pkg", [semverRange({ introduced: "0", fixed: "2.0.0" })]), // two kinds in one event
        npm("pkg", [semverRange({ introduced: 0 } as never)]),
        { package: { ecosystem: "npm", name: "pkg" }, versions: "1.0.0" },
      ]) {
        expect(check(made([entry]), "pkg", "1.0.0"), JSON.stringify(entry)).toEqual({
          status: "cannot-tell",
          reason: "Advisory TEST-1 gives a range for pkg that DepGuard can't read",
        });
      }
    });

    it("still reports a match found in another range when one range can't be read", () => {
      const record = made([
        npm("pkg", [semverRange({ introduced: "1.0.x" }, { fixed: "2.0.0" }), semverRange({ introduced: "0" }, { fixed: "3.0.0" })]),
      ]);
      expect(check(record, "pkg", "1.5.0")).toEqual(affected("<3.0.0", "3.0.0"));
    });
  });
});
