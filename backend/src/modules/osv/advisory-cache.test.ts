import { describe, expect, it } from "vitest";
import { createMemoryAdvisoryStore } from "../../test/memory-advisory-store.js";
import { createAdvisoryCache } from "./advisory-cache.js";
import type { OsvRecord, RecordLookup } from "./osv-client.js";

function record(id: string, modified: string, summary = `Advisory ${id}`): OsvRecord {
  return { id, modified, summary, affected: [{ package: { name: "pkg", ecosystem: "npm" } }] };
}

/** Stands in for OsvClient.getVulnerability; counts requests and how many run at the same time. */
function fakeOsv(records: OsvRecord[], failures: Record<string, string> = {}) {
  const asked: string[] = [];
  let running = 0;
  let mostAtOnce = 0;
  return {
    asked,
    mostAtOnce: () => mostAtOnce,
    async getVulnerability(id: string): Promise<RecordLookup> {
      asked.push(id);
      mostAtOnce = Math.max(mostAtOnce, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      const failure = failures[id];
      if (failure) return { ok: false, reason: failure };
      const found = records.find((r) => r.id === id);
      return found ? { ok: true, record: found } : { ok: false, reason: "OSV answered HTTP 404" };
    },
  };
}

describe("advisory cache", () => {
  it("fetches an advisory it doesn't have yet, keeps it, and returns the full record", async () => {
    const lodash = record("GHSA-35jh-r3h4-6jhm", "2026-10-17T02:55:38.085813876Z");
    const osv = fakeOsv([lodash]);
    const store = createMemoryAdvisoryStore();

    const found = await createAdvisoryCache({ osv, store }).load([{ id: "GHSA-35jh-r3h4-6jhm", modified: "2026-10-17T02:55:38.085813Z" }]);

    expect(found.get("GHSA-35jh-r3h4-6jhm")).toEqual({ ok: true, record: lodash });
    expect(osv.asked).toEqual(["GHSA-35jh-r3h4-6jhm"]);
    expect((await store.findMany(["GHSA-35jh-r3h4-6jhm"])).map((a) => a.record)).toEqual([lodash]);
  });

  it("uses the kept copy while OSV hasn't changed the advisory, although OSV writes the date with different precision", async () => {
    // Real OSV answers on 2026-12-15: querybatch gives microseconds, /v1/vulns/{id} gives nanoseconds.
    const kept = record("GHSA-35jh-r3h4-6jhm", "2026-10-17T02:55:38.085813876Z", "kept copy");
    const store = createMemoryAdvisoryStore([kept]);
    const osv = fakeOsv([record("GHSA-35jh-r3h4-6jhm", "2026-10-17T02:55:38.085813876Z", "from OSV")]);

    const found = await createAdvisoryCache({ osv, store }).load([{ id: "GHSA-35jh-r3h4-6jhm", modified: "2026-10-17T02:55:38.085813Z" }]);

    expect(osv.asked).toEqual([]);
    expect(found.get("GHSA-35jh-r3h4-6jhm")).toEqual({ ok: true, record: kept });
  });

  it("fetches again when OSV changed the advisory after the kept copy, and replaces the copy", async () => {
    const store = createMemoryAdvisoryStore([record("GHSA-1", "2026-10-17T02:55:38Z", "old text")]);
    const updated = record("GHSA-1", "2026-11-04T03:15:10.832238351Z", "new text");
    const osv = fakeOsv([updated]);

    const found = await createAdvisoryCache({ osv, store }).load([{ id: "GHSA-1", modified: "2026-11-04T03:15:10.832238Z" }]);

    expect(osv.asked).toEqual(["GHSA-1"]);
    expect(found.get("GHSA-1")).toEqual({ ok: true, record: updated });
    expect((await store.findMany(["GHSA-1"]))[0]?.record.summary).toBe("new text");
  });

  it("asks OSV once for an advisory that many packages list", async () => {
    const osv = fakeOsv([record("GHSA-1", "2026-01-01T00:00:00Z")]);
    const ref = { id: "GHSA-1", modified: "2026-01-01T00:00:00Z" };

    const found = await createAdvisoryCache({ osv, store: createMemoryAdvisoryStore() }).load([ref, ref, ref]);

    expect(osv.asked).toEqual(["GHSA-1"]);
    expect([...found.keys()]).toEqual(["GHSA-1"]);
  });

  it("goes by the latest date when packages list the same advisory with different dates", async () => {
    // Possible when OSV changes the advisory between two batches of one lookup.
    const store = createMemoryAdvisoryStore([record("GHSA-1", "2026-01-01T00:00:00Z", "old text")]);
    const osv = fakeOsv([record("GHSA-1", "2026-06-01T00:00:00Z", "new text")]);

    const found = await createAdvisoryCache({ osv, store }).load([
      { id: "GHSA-1", modified: "2026-01-01T00:00:00Z" },
      { id: "GHSA-1", modified: "2026-06-01T00:00:00Z" },
    ]);

    expect(osv.asked).toEqual(["GHSA-1"]);
    expect(found.get("GHSA-1")).toMatchObject({ ok: true, record: { summary: "new text" } });
  });

  it("reports an advisory it couldn't get, with OSV's reason, and still returns the others", async () => {
    const osv = fakeOsv([record("GHSA-ok", "2026-01-01T00:00:00Z")], { "GHSA-down": "OSV answered HTTP 503" });
    const store = createMemoryAdvisoryStore();

    const found = await createAdvisoryCache({ osv, store }).load([
      { id: "GHSA-down", modified: "2026-01-01T00:00:00Z" },
      { id: "GHSA-ok", modified: "2026-01-01T00:00:00Z" },
    ]);

    expect(found.get("GHSA-down")).toEqual({ ok: false, reason: "OSV answered HTTP 503" });
    expect(found.get("GHSA-ok")?.ok).toBe(true);
    expect((await store.findMany(["GHSA-down", "GHSA-ok"])).map((a) => a.osvId)).toEqual(["GHSA-ok"]);
  });

  it("doesn't fall back on an out-of-date copy when OSV changed the advisory but can't send it", async () => {
    // The change may be a new fixed version or a narrower range; the old copy could give a wrong finding.
    const store = createMemoryAdvisoryStore([record("GHSA-1", "2026-01-01T00:00:00Z")]);
    const osv = fakeOsv([], { "GHSA-1": "OSV did not answer in time (limit 10 s)" });

    const found = await createAdvisoryCache({ osv, store }).load([{ id: "GHSA-1", modified: "2026-06-01T00:00:00Z" }]);

    expect(found.get("GHSA-1")).toEqual({ ok: false, reason: "OSV did not answer in time (limit 10 s)" });
  });

  it("fetches several advisories at the same time, but no more than the limit", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `GHSA-${i}`);
    const osv = fakeOsv(ids.map((id) => record(id, "2026-01-01T00:00:00Z")));

    const found = await createAdvisoryCache({ osv, store: createMemoryAdvisoryStore(), concurrency: 3 }).load(
      ids.map((id) => ({ id, modified: "2026-01-01T00:00:00Z" })),
    );

    expect(osv.mostAtOnce()).toBe(3);
    expect([...found.values()].every((r) => r.ok)).toBe(true);
    expect(found.size).toBe(12);
  });
});
