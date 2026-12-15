import { describe, expect, it } from "vitest";
import { compareScans, countChanges, type ScanSnapshot, type SnapshotFinding } from "./compare-scans.js";

/** "lodash@4.17.20" → a checked package. Append "!" for one that couldn't be checked. */
function packages(...specs: string[]) {
  return specs.map((spec) => {
    const unchecked = spec.endsWith("!");
    const [name, version] = spec.replace(/!$/, "").split(/@(?=[^@]+$)/) as [string, string];
    return { name, version, unchecked };
  });
}

const finding = (pkg: string, osvId: string, severity: SnapshotFinding["severity"] = "HIGH"): SnapshotFinding => {
  const [packageName, version] = pkg.split(/@(?=[^@]+$)/) as [string, string];
  return { packageName, version, osvId, severity, summary: `${osvId} summary` };
};

const snapshot = (pkgs: string[], findings: SnapshotFinding[]): ScanSnapshot => ({ packages: packages(...pkgs), findings });

describe("comparing two scans of a project (tracker 11.2)", () => {
  it("treats a finding as the same when the package name and advisory id match, whatever the version", () => {
    const base = snapshot(["lodash@4.17.15"], [finding("lodash@4.17.15", "GHSA-a")]);
    const current = snapshot(["lodash@4.17.20"], [finding("lodash@4.17.20", "GHSA-a")]);

    expect(compareScans(current, base)).toEqual({ new: [], resolved: [], notChecked: [], unchanged: 1 });
  });

  describe("new findings, with the reason", () => {
    it("a package that wasn't in the earlier scan", () => {
      const base = snapshot(["ms@2.0.0"], []);
      const current = snapshot(["ms@2.0.0", "lodash@4.17.20"], [finding("lodash@4.17.20", "GHSA-a")]);

      expect(compareScans(current, base).new).toEqual([
        {
          packageName: "lodash",
          osvId: "GHSA-a",
          severity: "HIGH",
          summary: "GHSA-a summary",
          versions: ["4.17.20"],
          otherVersions: [],
          reason: "added",
        },
      ]);
    });

    it("a package whose version changed (e.g. a downgrade into a vulnerable range)", () => {
      const base = snapshot(["lodash@4.17.21"], []);
      const current = snapshot(["lodash@4.17.20"], [finding("lodash@4.17.20", "GHSA-a")]);

      expect(compareScans(current, base).new).toMatchObject([{ versions: ["4.17.20"], otherVersions: ["4.17.21"], reason: "version-changed" }]);
    });

    it("the same package version as before: the advisory data changed (e.g. a new advisory was published)", () => {
      const base = snapshot(["path-to-regexp@0.1.7"], []);
      const current = snapshot(["path-to-regexp@0.1.7"], [finding("path-to-regexp@0.1.7", "GHSA-new")]);

      expect(compareScans(current, base).new).toMatchObject([{ versions: ["0.1.7"], otherVersions: ["0.1.7"], reason: "same-version" }]);
    });

    it("the same version, but the earlier scan couldn't check it, so it may only have been missed", () => {
      const base = snapshot(["path-to-regexp@0.1.7!"], []);
      const current = snapshot(["path-to-regexp@0.1.7"], [finding("path-to-regexp@0.1.7", "GHSA-a")]);

      expect(compareScans(current, base).new).toMatchObject([{ reason: "not-checked-before" }]);
    });
  });

  describe("resolved findings, with the reason", () => {
    it("a package that was upgraded", () => {
      const base = snapshot(["minimatch@3.0.4"], [finding("minimatch@3.0.4", "GHSA-f8q6")]);
      const current = snapshot(["minimatch@3.1.2"], []);

      expect(compareScans(current, base).resolved).toEqual([
        {
          packageName: "minimatch",
          osvId: "GHSA-f8q6",
          severity: "HIGH",
          summary: "GHSA-f8q6 summary",
          versions: ["3.0.4"],
          otherVersions: ["3.1.2"],
          reason: "version-changed",
        },
      ]);
    });

    it("a package that is no longer in the lockfile", () => {
      const base = snapshot(["request@2.88.2", "ms@2.0.0"], [finding("request@2.88.2", "GHSA-r")]);
      const current = snapshot(["ms@2.0.0"], []);

      expect(compareScans(current, base).resolved).toMatchObject([{ otherVersions: [], reason: "removed" }]);
    });

    it("the same version: the advisory no longer lists it (changed or withdrawn)", () => {
      const base = snapshot(["ms@2.0.0"], [finding("ms@2.0.0", "GHSA-gone")]);
      const current = snapshot(["ms@2.0.0"], []);

      expect(compareScans(current, base).resolved).toMatchObject([{ reason: "same-version" }]);
    });
  });

  it("doesn't call a finding resolved when its package couldn't be checked in the newer scan", () => {
    // E.g. OSV was down: the finding may well still be there.
    const base = snapshot(["lodash@4.17.20", "ms@2.0.0"], [finding("lodash@4.17.20", "GHSA-a"), finding("ms@2.0.0", "GHSA-m")]);
    const current = snapshot(["lodash@4.17.20!", "ms@2.0.1"], []);

    const result = compareScans(current, base);

    expect(result.resolved.map((f) => f.packageName)).toEqual(["ms"]);
    expect(result.notChecked).toMatchObject([{ packageName: "lodash", osvId: "GHSA-a", reason: "not-checked-now", otherVersions: ["4.17.20"] }]);
  });

  it("lists every copy's version once when a package is installed in several versions", () => {
    const base = snapshot(["debug@2.6.9", "debug@4.3.1"], []);
    const current = snapshot(
      ["debug@2.6.9", "debug@4.3.1", "debug@2.6.8"],
      [finding("debug@2.6.8", "GHSA-d"), finding("debug@2.6.9", "GHSA-d"), finding("debug@2.6.9", "GHSA-d")],
    );

    expect(compareScans(current, base).new).toMatchObject([
      { versions: ["2.6.8", "2.6.9"], otherVersions: ["2.6.9", "4.3.1"], reason: "version-changed" },
    ]);
  });

  it("lists versions in SemVer order, not as text (9.0.0 before 10.0.0)", () => {
    const base = snapshot([], []);
    const current = snapshot(["semver@10.0.0", "semver@9.0.0"], [finding("semver@10.0.0", "GHSA-s"), finding("semver@9.0.0", "GHSA-s")]);

    expect(compareScans(current, base).new).toMatchObject([{ versions: ["9.0.0", "10.0.0"] }]);
  });

  it("puts the most severe first, then sorts by package name and advisory id", () => {
    const base = snapshot([], []);
    const current = snapshot(
      ["a@1.0.0", "b@1.0.0", "c@1.0.0"],
      [
        finding("c@1.0.0", "GHSA-1", "LOW"),
        finding("b@1.0.0", "GHSA-2", "UNKNOWN"),
        finding("b@1.0.0", "GHSA-1", "CRITICAL"),
        finding("a@1.0.0", "GHSA-3", "MEDIUM"),
        finding("a@1.0.0", "GHSA-2", "CRITICAL"),
      ],
    );

    expect(compareScans(current, base).new.map((f) => `${f.severity} ${f.packageName} ${f.osvId}`)).toEqual([
      "CRITICAL a GHSA-2",
      "CRITICAL b GHSA-1",
      "MEDIUM a GHSA-3",
      "LOW c GHSA-1",
      "UNKNOWN b GHSA-2",
    ]);
  });

  it("counts the findings both scans have once per package and advisory", () => {
    const both = [finding("debug@2.6.9", "GHSA-d"), finding("debug@2.6.9", "GHSA-d"), finding("ms@2.0.0", "GHSA-m")];
    expect(compareScans(snapshot(["debug@2.6.9", "ms@2.0.0"], both), snapshot(["debug@2.6.9", "ms@2.0.0"], both)).unchanged).toBe(2);
  });
});

describe("counting the changes for the history table", () => {
  it("gives the same numbers as the full comparison", () => {
    const base = snapshot(
      ["lodash@4.17.20", "ms@2.0.0", "qs@6.5.2"],
      [finding("lodash@4.17.20", "GHSA-a"), finding("ms@2.0.0", "GHSA-m"), finding("qs@6.5.2", "GHSA-q")],
    );
    const current = snapshot(
      ["lodash@4.17.20!", "ms@2.0.1", "qs@6.5.2", "axios@0.21.0"],
      [finding("qs@6.5.2", "GHSA-q"), finding("axios@0.21.0", "GHSA-x"), finding("axios@0.21.0", "GHSA-y")],
    );

    const full = compareScans(current, base);
    expect(countChanges(current, base)).toEqual({ new: full.new.length, resolved: full.resolved.length, notChecked: full.notChecked.length });
    expect(countChanges(current, base)).toEqual({ new: 2, resolved: 1, notChecked: 1 });
  });
});
