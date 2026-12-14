import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOsvClient, type PackageVersion } from "./osv-client.js";

interface SentQuery {
  package: { name: string; ecosystem: string };
  version: string;
  page_token?: string;
}

interface SentRequest {
  url: string;
  method: string;
  contentType: string | null;
  queries: SentQuery[];
}

type Answer = Response | "network-error" | "hang";

/**
 * A stand-in for api.osv.dev that follows what the real API did when we tried it (2026-12-13):
 * more than 1,000 queries is HTTP 400 "too many queries", a package without advisories is `{}`,
 * and results come back in the order of the queries.
 */
function fakeOsv(advisories: Record<string, string[]> = {}, script: (request: SentRequest, n: number) => Answer | undefined = () => undefined) {
  const requests: SentRequest[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const queries = (JSON.parse(String(init?.body)) as { queries: SentQuery[] }).queries;
    const request: SentRequest = {
      url: String(input),
      method: init?.method ?? "GET",
      contentType: new Headers(init?.headers).get("content-type"),
      queries,
    };
    requests.push(request);
    const answer = script(request, requests.length);
    if (answer === "network-error") throw new TypeError("fetch failed");
    if (answer === "hang") {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    }
    if (answer) return answer;
    if (queries.length > 1000) return Response.json({ code: 3, message: "too many queries" }, { status: 400 });
    return Response.json({
      results: queries.map((q) => {
        const ids = advisories[`${q.package.name}@${q.version}`] ?? [];
        return ids.length === 0 ? {} : { vulns: ids.map((id) => ({ id, modified: "2026-11-04T03:15:10Z" })) };
      }),
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}

const noWait = async () => {};

function packages(count: number, prefix = "pkg"): PackageVersion[] {
  return Array.from({ length: count }, (_, i) => ({ name: `${prefix}-${i}`, version: "1.0.0" }));
}

describe("OSV client: querying packages", () => {
  it("asks OSV's batch endpoint about each npm package and version, and returns the advisory ids in the same order", async () => {
    const osv = fakeOsv({ "lodash@4.17.20": ["GHSA-35jh-r3h4-6jhm", "GHSA-29mw-wpgm-hmr9"] });
    const client = createOsvClient({ fetch: osv.fetch, sleep: noWait });

    const results = await client.queryPackages([
      { name: "is-number", version: "7.0.0" },
      { name: "lodash", version: "4.17.20" },
    ]);

    expect(osv.requests).toHaveLength(1);
    expect(osv.requests[0]).toMatchObject({
      url: "https://api.osv.dev/v1/querybatch",
      method: "POST",
      contentType: "application/json",
      queries: [
        { package: { name: "is-number", ecosystem: "npm" }, version: "7.0.0" },
        { package: { name: "lodash", ecosystem: "npm" }, version: "4.17.20" },
      ],
    });
    expect(results).toEqual([
      { checked: true, vulnerabilities: [] },
      {
        checked: true,
        vulnerabilities: [
          { id: "GHSA-35jh-r3h4-6jhm", modified: "2026-11-04T03:15:10Z" },
          { id: "GHSA-29mw-wpgm-hmr9", modified: "2026-11-04T03:15:10Z" },
        ],
      },
    ]);
  });

  it("sends nothing when there are no packages", async () => {
    const osv = fakeOsv();
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([]);
    expect(results).toEqual([]);
    expect(osv.requests).toHaveLength(0);
  });

  it("splits a big lockfile into batches of at most 1,000, the most OSV accepts, and keeps the order", async () => {
    const list = packages(2500);
    const osv = fakeOsv({ "pkg-0@1.0.0": ["A"], "pkg-1000@1.0.0": ["B"], "pkg-2499@1.0.0": ["C"] });

    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages(list);

    expect(osv.requests.map((r) => r.queries.length)).toEqual([1000, 1000, 500]);
    expect(results).toHaveLength(2500);
    expect(results.every((r) => r.checked)).toBe(true);
    const ids = (i: number) => {
      const r = results[i];
      return r?.checked ? r.vulnerabilities.map((v) => v.id) : null;
    };
    expect([ids(0), ids(999), ids(1000), ids(2499)]).toEqual([["A"], [], ["B"], ["C"]]);
  });

  it("asks once about a name and version that appear several times in the lockfile", async () => {
    const osv = fakeOsv({ "ms@2.0.0": ["GHSA-w9mr-4mfr-499f"] });
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([
      { name: "ms", version: "2.0.0" },
      { name: "ms", version: "2.1.3" },
      { name: "ms", version: "2.0.0" },
    ]);

    expect(osv.requests[0]?.queries.map((q) => q.version)).toEqual(["2.0.0", "2.1.3"]);
    expect(results.map((r) => (r.checked ? r.vulnerabilities.length : -1))).toEqual([1, 0, 1]);
  });
});

describe("OSV client: more pages of results", () => {
  it("asks again with the page token, only for the packages that have more, and joins the pages", async () => {
    const osv = fakeOsv({}, (request, n) => {
      if (n === 1) {
        return Response.json({
          results: [{ vulns: [{ id: "P1", modified: "m" }], next_page_token: "token-a" }, { vulns: [{ id: "Q1", modified: "m" }] }],
        });
      }
      if (n === 2) return Response.json({ results: request.queries.map(() => ({ vulns: [{ id: "P2", modified: "m" }] })) });
      return undefined;
    });

    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([
      { name: "p", version: "1.0.0" },
      { name: "q", version: "1.0.0" },
    ]);

    expect(osv.requests).toHaveLength(2);
    expect(osv.requests[1]?.queries).toEqual([{ package: { name: "p", ecosystem: "npm" }, version: "1.0.0", page_token: "token-a" }]);
    expect(results).toEqual([
      { checked: true, vulnerabilities: [{ id: "P1", modified: "m" }, { id: "P2", modified: "m" }] },
      { checked: true, vulnerabilities: [{ id: "Q1", modified: "m" }] },
    ]);
  });

  it("doesn't count a package as checked when its first page arrived but a later page failed", async () => {
    const osv = fakeOsv({}, (_r, n) =>
      n === 1 ? Response.json({ results: [{ vulns: [{ id: "P1", modified: "m" }], next_page_token: "t" }] }) : new Response("down", { status: 503 }),
    );

    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([{ name: "p", version: "1.0.0" }]);

    expect(results).toEqual([{ checked: false, reason: expect.stringMatching(/HTTP 503/) }]);
  });

  it("gives up on a package whose pages never end, instead of asking forever", async () => {
    const osv = fakeOsv({}, (request) =>
      Response.json({
        results: request.queries.map((q) => (q.package.name === "endless" ? { next_page_token: "again" } : {})),
      }),
    );

    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait, maxPages: 5 }).queryPackages([
      { name: "endless", version: "1.0.0" },
      { name: "fine", version: "1.0.0" },
    ]);

    expect(osv.requests).toHaveLength(5);
    expect(results[0]).toMatchObject({ checked: false, reason: expect.stringMatching(/pages/) });
    expect(results[1]).toEqual({ checked: true, vulnerabilities: [] });
  });
});

describe("OSV client: when OSV doesn't answer properly", () => {
  it.each([429, 500, 502, 503, 504])("tries again after HTTP %i, waiting longer each time", async (status) => {
    const sleeps: number[] = [];
    const osv = fakeOsv({ "a@1.0.0": ["X"] }, (_r, n) => (n <= 2 ? new Response("busy", { status }) : undefined));

    const results = await createOsvClient({
      fetch: osv.fetch,
      backoffMs: 100,
      sleep: async (ms) => void sleeps.push(ms),
    }).queryPackages([{ name: "a", version: "1.0.0" }]);

    expect(osv.requests).toHaveLength(3);
    expect(sleeps).toEqual([100, 200]);
    expect(results).toEqual([{ checked: true, vulnerabilities: [{ id: "X", modified: "2026-11-04T03:15:10Z" }] }]);
  });

  it("tries again when OSV can't be reached", async () => {
    const osv = fakeOsv({}, (_r, n) => (n === 1 ? "network-error" : undefined));
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([{ name: "a", version: "1.0.0" }]);
    expect(osv.requests).toHaveLength(2);
    expect(results).toEqual([{ checked: true, vulnerabilities: [] }]);
  });

  it("stops after 3 tries and marks the packages as not checked, with the reason", async () => {
    const osv = fakeOsv({}, () => new Response("down", { status: 503 }));
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([
      { name: "a", version: "1.0.0" },
      { name: "b", version: "1.0.0" },
    ]);

    expect(osv.requests).toHaveLength(3);
    expect(results).toEqual([
      { checked: false, reason: expect.stringMatching(/HTTP 503/) },
      { checked: false, reason: expect.stringMatching(/HTTP 503/) },
    ]);
  });

  it("doesn't retry a request OSV rejected (HTTP 400): the same request would fail again", async () => {
    const osv = fakeOsv({}, () => Response.json({ code: 3, message: "bad" }, { status: 400 }));
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([{ name: "a", version: "1.0.0" }]);

    expect(osv.requests).toHaveLength(1);
    expect(results).toEqual([{ checked: false, reason: expect.stringMatching(/HTTP 400/) }]);
  });

  it("stops waiting for a request after the time limit, then tries again", async () => {
    const osv = fakeOsv({}, (_r, n) => (n === 1 ? "hang" : undefined));
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait, timeoutMs: 20 }).queryPackages([
      { name: "a", version: "1.0.0" },
    ]);

    expect(osv.requests).toHaveLength(2);
    expect(results).toEqual([{ checked: true, vulnerabilities: [] }]);
  });

  it("reports a time-out when every try is too slow", async () => {
    const osv = fakeOsv({}, () => "hang");
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait, timeoutMs: 20 }).queryPackages([
      { name: "a", version: "1.0.0" },
    ]);

    expect(osv.requests).toHaveLength(3);
    expect(results).toEqual([{ checked: false, reason: expect.stringMatching(/in time/) }]);
  });

  it.each([
    ["not JSON", () => new Response("<html>proxy error</html>", { status: 200 })],
    ["fewer results than queries", () => Response.json({ results: [] })],
    ["vulns that aren't a list", () => Response.json({ results: [{ vulns: "GHSA-1" }] })],
    ["an advisory without an id", () => Response.json({ results: [{ vulns: [{ modified: "m" }] }] })],
  ])("doesn't trust a response with %s", async (_label, answer) => {
    const osv = fakeOsv({}, answer);
    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages([{ name: "a", version: "1.0.0" }]);
    expect(results).toEqual([{ checked: false, reason: expect.stringMatching(/couldn't read/) }]);
  });

  it("keeps the results of the batches that worked when one batch fails", async () => {
    const list = packages(1500);
    const osv = fakeOsv({ "pkg-0@1.0.0": ["A"] }, (request) =>
      request.queries.some((q) => q.package.name === "pkg-1200") ? new Response("down", { status: 503 }) : undefined,
    );

    const results = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).queryPackages(list);

    expect(results[0]).toEqual({ checked: true, vulnerabilities: [{ id: "A", modified: "2026-11-04T03:15:10Z" }] });
    expect(results.slice(0, 1000).every((r) => r.checked)).toBe(true);
    expect(results.slice(1000).every((r) => !r.checked)).toBe(true);
  });
});

/** A real record, fetched from GET /v1/vulns/GHSA-35jh-r3h4-6jhm on 2026-12-15. */
const lodashRecord = JSON.parse(
  readFileSync(new URL("../../../../test-fixtures/osv-records/GHSA-35jh-r3h4-6jhm.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

/** A stand-in for GET /v1/vulns/{id}: unknown ids get 404 "Vulnerability not found", as the real API does. */
function fakeRecords(records: Record<string, unknown>[], script: (url: string, n: number) => Answer | undefined = () => undefined) {
  const urls: string[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    const answer = script(url, urls.length);
    if (answer === "network-error") throw new TypeError("fetch failed");
    if (answer === "hang") {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    }
    if (answer) return answer;
    const id = decodeURIComponent(url.split("/v1/vulns/")[1] ?? "");
    const record = records.find((r) => r.id === id);
    return record ? Response.json(record) : Response.json({ code: 5, message: "Vulnerability not found" }, { status: 404 });
  };
  return { fetch: fetch as typeof globalThis.fetch, urls };
}

describe("OSV client: one full advisory record", () => {
  it("gets the record from /v1/vulns/{id} and keeps all of it, affected ranges included", async () => {
    const osv = fakeRecords([lodashRecord]);
    const result = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).getVulnerability("GHSA-35jh-r3h4-6jhm");

    expect(osv.urls).toEqual(["https://api.osv.dev/v1/vulns/GHSA-35jh-r3h4-6jhm"]);
    expect(result).toEqual({ ok: true, record: lodashRecord });
  });

  it("encodes the id, so an id from a response can't point the request at another path", async () => {
    const osv = fakeRecords([]);
    await createOsvClient({ fetch: osv.fetch, sleep: noWait }).getVulnerability("a/../querybatch?x=1");
    expect(osv.urls).toEqual(["https://api.osv.dev/v1/vulns/a%2F..%2Fquerybatch%3Fx%3D1"]);
  });

  it("reports an id OSV doesn't know (HTTP 404) without asking again", async () => {
    const osv = fakeRecords([]);
    const result = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).getVulnerability("GHSA-0000-0000-0000");

    expect(osv.urls).toHaveLength(1);
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/HTTP 404/) });
  });

  it("tries again when OSV is busy, like the batch lookup", async () => {
    const osv = fakeRecords([lodashRecord], (_url, n) => (n === 1 ? new Response("busy", { status: 503 }) : undefined));
    const result = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).getVulnerability("GHSA-35jh-r3h4-6jhm");

    expect(osv.urls).toHaveLength(2);
    expect(result.ok).toBe(true);
  });

  it.each([
    ["a record for a different id", { ...lodashRecord, id: "GHSA-29mw-wpgm-hmr9" }],
    ["no modified date", { ...lodashRecord, modified: undefined }],
    ["a modified date that isn't a date", { ...lodashRecord, modified: "yesterday" }],
    ["affected that isn't a list", { ...lodashRecord, affected: "lodash" }],
    ["aliases that aren't text", { ...lodashRecord, aliases: [2021] }],
  ])("doesn't trust %s", async (_label, record) => {
    const osv = fakeRecords([], () => Response.json(record));
    const result = await createOsvClient({ fetch: osv.fetch, sleep: noWait }).getVulnerability("GHSA-35jh-r3h4-6jhm");
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/couldn't read/) });
  });
});

/** Talks to the real api.osv.dev. Off by default; run with OSV_LIVE=1. */
describe.skipIf(!process.env.OSV_LIVE)("OSV client against the real API", () => {
  it("finds lodash 4.17.20's known command-injection advisory and nothing for is-number 7.0.0", async () => {
    const [lodash, isNumber] = await createOsvClient().queryPackages([
      { name: "lodash", version: "4.17.20" },
      { name: "is-number", version: "7.0.0" },
    ]);
    expect(lodash?.checked && lodash.vulnerabilities.map((v) => v.id)).toContain("GHSA-35jh-r3h4-6jhm");
    expect(isNumber).toEqual({ checked: true, vulnerabilities: [] });
  });

  it("gets lodash's advisory record with its CVE id and the range fixed in 4.17.21", async () => {
    const result = await createOsvClient().getVulnerability("GHSA-35jh-r3h4-6jhm");
    expect(result).toMatchObject({
      ok: true,
      record: {
        id: "GHSA-35jh-r3h4-6jhm",
        aliases: ["CVE-2021-23337"],
        // The advisory also covers lodash-es and other copies of lodash, each in its own entry.
        affected: expect.arrayContaining([
          expect.objectContaining({
            package: expect.objectContaining({ name: "lodash", ecosystem: "npm" }),
            ranges: [expect.objectContaining({ events: [{ introduced: "0" }, { fixed: "4.17.21" }] })],
          }),
        ]),
      },
    });
  });
});
