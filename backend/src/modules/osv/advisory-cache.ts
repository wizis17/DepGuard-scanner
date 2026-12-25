import type { AdvisoryStore } from "./advisory-store.js";
import { OSV_STOPPED, OSV_TIME_LIMIT_MS, type OsvClient, type RecordLookup, type VulnerabilityRef } from "./osv-client.js";

export interface AdvisoryCacheOptions {
  osv: Pick<OsvClient, "getVulnerability">;
  store: AdvisoryStore;
  /** Most record requests to OSV at the same time. */
  concurrency?: number;
  /** The clock; only tests replace it. */
  now?: () => number;
}

export interface AdvisoryCache {
  /**
   * The full record of each advisory id the batch lookup listed (step 9.2), keyed by id. A kept
   * copy is used while OSV hasn't changed the advisory since; otherwise the record is fetched
   * and kept. An advisory that can't be had comes back `ok: false` with the reason.
   */
  load(refs: VulnerabilityRef[]): Promise<Map<string, RecordLookup>>;
}

/**
 * Compared as times, not text: querybatch writes `modified` with microseconds and /v1/vulns/{id}
 * with nanoseconds, so the text never matches. PostgreSQL keeps milliseconds, so both sides are
 * compared to the millisecond. A date that isn't one counts as changed.
 */
function changedSince(keptModifiedAt: Date, osvModified: string) {
  const modified = Date.parse(osvModified);
  return Number.isNaN(modified) || modified > keptModifiedAt.getTime();
}

export function createAdvisoryCache({ osv, store, concurrency = 5, now = Date.now }: AdvisoryCacheOptions): AdvisoryCache {
  return {
    async load(refs) {
      // Many packages can list the same advisory; it is looked up once, with the latest date seen.
      const latest = new Map<string, string>();
      for (const { id, modified } of refs) {
        const seen = latest.get(id);
        if (seen === undefined || Date.parse(modified) > Date.parse(seen)) latest.set(id, modified);
      }

      const found = new Map<string, RecordLookup>();
      const kept = new Map((await store.findMany([...latest.keys()])).map((a) => [a.osvId, a]));
      const toFetch: string[] = [];
      for (const [id, modified] of latest) {
        const copy = kept.get(id);
        if (copy && !changedSince(copy.modifiedAt, modified)) found.set(id, { ok: true, record: copy.record });
        else toFetch.push(id);
      }

      // A few requests at a time: faster than one by one, without flooding OSV. If OSV can't send
      // a changed advisory, the old copy is not used: the change may be a new fixed version.
      // After the time limit the rest isn't asked for (tracker 14.3); what was kept helps the next scan.
      const deadline = now() + OSV_TIME_LIMIT_MS;
      let next = 0;
      const worker = async () => {
        while (next < toFetch.length) {
          const id = toFetch[next++]!;
          if (now() >= deadline) {
            found.set(id, { ok: false, reason: OSV_STOPPED });
            continue;
          }
          const result = await osv.getVulnerability(id);
          if (result.ok) await store.save(result.record);
          found.set(id, result);
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, toFetch.length) }, worker));

      // Same order as the ids were first listed, so results don't depend on which request ended first.
      return new Map([...latest.keys()].map((id) => [id, found.get(id)!]));
    },
  };
}
