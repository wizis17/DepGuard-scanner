import type { AdvisoryCache } from "../osv/advisory-cache.js";
import type { OsvClient, PackageCheck, RecordLookup } from "../osv/osv-client.js";
import type { ScanRunStore, UncheckedPackage } from "./scan-run-store.js";

export interface ScanRunnerOptions {
  store: ScanRunStore;
  osv: Pick<OsvClient, "queryPackages">;
  advisories: AdvisoryCache;
  /** Where unexpected errors go (the server log); the user only sees a safe message. */
  logError: (error: unknown) => void;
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
 * The scan run (guide §9 steps 6–8, tracker 9.3): PENDING → RUNNING → asks OSV about every
 * package → full advisory records → COMPLETED, or PARTIAL when any package couldn't be checked
 * or the upload skipped lockfile entries. A PARTIAL scan is never presented as clean (§10).
 * Matching the records against the installed versions comes in week 10, between lookup and finish.
 */
export function createScanRunner({ store, osv, advisories, logError }: ScanRunnerOptions): ScanRunner {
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
        scan.dependencies.forEach((dependency, i) => {
          const reason = whyUnchecked(checks[i]!, records);
          if (reason !== null) unchecked.push({ dependencyId: dependency.id, reason });
        });

        const status = unchecked.length > 0 || scan.skippedCount > 0 ? "PARTIAL" : "COMPLETED";
        await store.finish(scanId, { status, unchecked });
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
