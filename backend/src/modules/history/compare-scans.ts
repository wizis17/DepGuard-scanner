import semver from "semver";

/** The database's `Severity` enum. */
export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "UNKNOWN";

export interface SnapshotPackage {
  name: string;
  version: string;
  /** OSV gave no usable answer for it in this scan (Dependency.uncheckedReason). */
  unchecked: boolean;
}

/** One saved finding: a package copy and an advisory affecting it. */
export interface SnapshotFinding {
  packageName: string;
  version: string;
  osvId: string;
  severity: Severity;
  summary: string | null;
}

/** What a finished scan saw: its packages and its findings. */
export interface ScanSnapshot {
  packages: SnapshotPackage[];
  findings: SnapshotFinding[];
}

/**
 * Why a finding appears in one scan and not the other, worked out from the package versions:
 * - added / removed: the package is only in one of the scans;
 * - version-changed: it is in both with different versions ("upgraded to …");
 * - same-version: same version, so the advisory data changed (new, edited or withdrawn advisory);
 * - not-checked-before: same version, but the earlier scan couldn't check it (it may only have been missed);
 * - not-checked-now: the newer scan couldn't check the package, so the finding may still be there.
 */
export type ChangeReason = "added" | "removed" | "version-changed" | "same-version" | "not-checked-before" | "not-checked-now";

export interface ChangedFinding {
  packageName: string;
  osvId: string;
  severity: Severity;
  summary: string | null;
  /** Versions of the package with this finding, in the scan that has it. */
  versions: string[];
  /** Versions of the package in the other scan; empty if it isn't there. */
  otherVersions: string[];
  reason: ChangeReason;
}

export interface ScanComparison {
  /** In the newer scan only. */
  new: ChangedFinding[];
  /** In the earlier scan only, and the newer scan did check the package. */
  resolved: ChangedFinding[];
  /** In the earlier scan only, but the newer scan couldn't check the package: not counted as resolved. */
  notChecked: ChangedFinding[];
  /** Findings both scans have (per package name and advisory). */
  unchanged: number;
}

const SEVERITY_ORDER: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];

/** The wireframe's rule: a finding is the same when the package name and the advisory id match. */
const keyOf = (f: { packageName: string; osvId: string }) => `${f.packageName}\u0000${f.osvId}`;

function groupByKey(findings: SnapshotFinding[]) {
  const groups = new Map<string, SnapshotFinding[]>();
  for (const f of findings) groups.set(keyOf(f), [...(groups.get(keyOf(f)) ?? []), f]);
  return groups;
}

/** SemVer order where both are versions, else code-point order; duplicates removed. */
function sortedVersions(versions: Iterable<string>) {
  return [...new Set(versions)].sort((a, b) =>
    semver.valid(a) && semver.valid(b) ? semver.compare(a, b) : a < b ? -1 : a > b ? 1 : 0,
  );
}

/** Keys only in one scan, split into resolved and not checked by whether the newer scan checked the package. */
function classify(current: ScanSnapshot, base: ScanSnapshot) {
  const now = groupByKey(current.findings);
  const before = groupByKey(base.findings);
  const uncheckedNow = new Set(current.packages.filter((p) => p.unchecked).map((p) => p.name));
  const gone = [...before.keys()].filter((key) => !now.has(key));
  return {
    now,
    before,
    added: [...now.keys()].filter((key) => !before.has(key)),
    resolved: gone.filter((key) => !uncheckedNow.has(before.get(key)![0]!.packageName)),
    notChecked: gone.filter((key) => uncheckedNow.has(before.get(key)![0]!.packageName)),
    unchanged: [...now.keys()].filter((key) => before.has(key)).length,
  };
}

/** The numbers for the history table's "Since previous" column; same rules as compareScans. */
export function countChanges(current: ScanSnapshot, base: ScanSnapshot) {
  const { added, resolved, notChecked } = classify(current, base);
  return { new: added.length, resolved: resolved.length, notChecked: notChecked.length };
}

function bySeverityThenName(a: ChangedFinding, b: ChangedFinding) {
  const order = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
  if (order !== 0) return order;
  if (a.packageName !== b.packageName) return a.packageName < b.packageName ? -1 : 1;
  return a.osvId < b.osvId ? -1 : a.osvId > b.osvId ? 1 : 0;
}

/**
 * Tracker 11.2, decision D37. What changed between two finished scans of the same project:
 * findings only in `current` are new, findings only in `base` are resolved, except when
 * `current` couldn't check the package: those are listed apart and never called resolved, so an
 * OSV outage doesn't look like fixed problems. Each entry says why, from the package versions.
 */
export function compareScans(current: ScanSnapshot, base: ScanSnapshot): ScanComparison {
  const { now, before, added, resolved, notChecked, unchanged } = classify(current, base);

  const versionsIn = (scan: ScanSnapshot, name: string) => sortedVersions(scan.packages.filter((p) => p.name === name).map((p) => p.version));

  function entry(group: SnapshotFinding[], other: ScanSnapshot, reason: (versions: string[], otherVersions: string[]) => ChangeReason): ChangedFinding {
    const { packageName, osvId, severity, summary } = group[0]!;
    const versions = sortedVersions(group.map((f) => f.version));
    const otherVersions = versionsIn(other, packageName);
    return { packageName, osvId, severity, summary, versions, otherVersions, reason: reason(versions, otherVersions) };
  }

  const sameVersions = (versions: string[], otherVersions: string[]) => versions.every((v) => otherVersions.includes(v));

  const newEntries = added.map((key) =>
    entry(now.get(key)!, base, (versions, otherVersions) => {
      if (otherVersions.length === 0) return "added";
      if (!sameVersions(versions, otherVersions)) return "version-changed";
      const name = now.get(key)![0]!.packageName;
      const missedBefore = base.packages.some((p) => p.name === name && p.unchecked && versions.includes(p.version));
      return missedBefore ? "not-checked-before" : "same-version";
    }),
  );
  const resolvedEntries = resolved.map((key) =>
    entry(before.get(key)!, current, (versions, otherVersions) => {
      if (otherVersions.length === 0) return "removed";
      return sameVersions(versions, otherVersions) ? "same-version" : "version-changed";
    }),
  );
  const notCheckedEntries = notChecked.map((key) => entry(before.get(key)!, current, () => "not-checked-now"));

  return {
    new: newEntries.sort(bySeverityThenName),
    resolved: resolvedEntries.sort(bySeverityThenName),
    notChecked: notCheckedEntries.sort(bySeverityThenName),
    unchanged,
  };
}
