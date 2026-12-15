import { matchAdvisory } from "../matcher/match-advisory.js";
import type { AdvisoryCache } from "../osv/advisory-cache.js";
import type { OsvClient, PackageCheck, RecordLookup } from "../osv/osv-client.js";
import type { FoundVulnerability, PackageToCheck, ScanRunStore, UncheckedPackage } from "./scan-run-store.js";

export interface ScanRunnerOptions {
  store: ScanRunStore;
  osv: Pick<OsvClient, "queryPackages">;
  advisories: AdvisoryCache;
  /** Where unexpected errors go (the server log); the user only sees a safe message. */
  logError: (error: unknown) => void;
  /** Where an advisory OSV lists but its own record doesn't confirm is noted (the server log). */
  logWarning?: (message: string) => void;
}

export type FinalStatus = "COMPLETED" | "PARTIAL" | "FAILED";

export interface ScanRunner {
  /** Runs a PENDING scan to the end; null if the scan wasn't waiting to run. Never throws for OSV problems. */
  run(scanId: string): Promise<FinalStatus | null>;
}

export const NO_PACKAGES = "The lockfile has no packages DepGuard can check, so there was nothing to scan.";
export const UNEXPECTED_ERROR = "The scan stopped because of an unexpected error. Try again.";

/** Why a package can't count as checked, or null if it can. */
function whyUnchecked(check: PackageCheck, records: Map<string, RecordLookup>): string | null {
  if (!check.checked) return check.reason;
  // Without an advisory's record its affected ranges are unknown, so "not affected" can't be claimed.
  for (const { id } of check.vulnerabilities) {
    const record = records.get(id);
    if (!record?.ok) return `Advisory ${id} couldn't be fetched: ${record?.reason ?? "no answer"}`;
  }
  return null;
}

/**
 * The findings for one checked package (D36). OSV's batch answer already lists only advisories
 * that affect this version; the matcher (10.1, 10.2) adds the range and the fix, and checks it.
 * When the record doesn't confirm OSV's answer, the finding is kept without a range or fix and
 * the reason is logged: OSV is the source, and a finding DepGuard can't disprove is never dropped.
 * Withdrawn advisories are left out.
 */
function findingsFor(
  dependency: PackageToCheck,
  check: Extract<PackageCheck, { checked: true }>,
  records: Map<string, RecordLookup>,
  logWarning: (message: string) => void,
): FoundVulnerability[] {
  return check.vulnerabilities.flatMap(({ id }): FoundVulnerability[] => {
    const lookup = records.get(id);
    if (!lookup?.ok) return []; // not reached: such a package is unchecked (whyUnchecked)
    if (lookup.record.withdrawn) return [];

    const match = matchAdvisory(lookup.record, dependency);
    if (match.status === "affected") {
      return [{ dependencyId: dependency.id, osvId: id, affectedRange: match.ranges.join(" || "), fixedVersion: match.fixedVersion }];
    }
    const why = match.status === "cannot-tell" ? match.reason : "its record doesn't put this version in its affected ranges";
    logWarning(`OSV lists ${id} for ${dependency.name}@${dependency.version}, but ${why}; kept as a finding without range or fix`);
    return [{ dependencyId: dependency.id, osvId: id, affectedRange: null, fixedVersion: null }];
  });
}

/**
 * The scan run (guide §9 steps 6–8, tracker 9.3): PENDING → RUNNING → asks OSV about every
 * package → full advisory records → COMPLETED, or PARTIAL when any package couldn't be checked
 * or the upload skipped lockfile entries. A PARTIAL scan is never presented as clean (§10).
 * Each advisory is matched against the installed version and saved as a finding (D36).
 */
export function createScanRunner({ store, osv, advisories, logError, logWarning = () => {} }: ScanRunnerOptions): ScanRunner {
  return {
    async run(scanId) {
      const scan = await store.start(scanId);
      if (!scan) return null;
      try {
        if (scan.dependencies.length === 0) {
          await store.fail(scanId, NO_PACKAGES);
          return "FAILED";
        }

        const checks = await osv.queryPackages(scan.dependencies);
        const records = await advisories.load(checks.flatMap((c) => (c.checked ? c.vulnerabilities : [])));

        const unchecked: UncheckedPackage[] = [];
        const findings: FoundVulnerability[] = [];
        scan.dependencies.forEach((dependency, i) => {
          const check = checks[i]!;
          const reason = whyUnchecked(check, records);
          if (reason !== null) unchecked.push({ dependencyId: dependency.id, reason });
          else if (check.checked) findings.push(...findingsFor(dependency, check, records, logWarning));
        });

        const status = unchecked.length > 0 || scan.skippedCount > 0 ? "PARTIAL" : "COMPLETED";
        await store.finish(scanId, { status, unchecked, findings });
        return status;
      } catch (error) {
        // A bug or a database problem, not OSV (OSV problems come back as "not checked").
        logError(error);
        await store.fail(scanId, UNEXPECTED_ERROR);
        return "FAILED";
      }
    },
  };
}
