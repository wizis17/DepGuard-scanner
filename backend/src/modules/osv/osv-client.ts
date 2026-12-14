import { z } from "zod";

/**
 * Client for OSV's batch lookup, POST https://api.osv.dev/v1/querybatch (guide §9 step 6).
 * It answers "which advisories does OSV list for this package and version?" with advisory ids
 * only; the full records come from /v1/vulns/{id} (step 9.2), and whether the installed version
 * really is affected is decided by the matching engine (week 10), never here.
 */

export interface PackageVersion {
  name: string;
  version: string;
}

/** What querybatch returns for one advisory: its id and when OSV last changed it. */
export interface VulnerabilityRef {
  id: string;
  modified: string;
}

/** One answer per package. `checked: false` means OSV gave no usable answer: never read it as "no advisories". */
export type PackageCheck = { checked: true; vulnerabilities: VulnerabilityRef[] } | { checked: false; reason: string };

export interface OsvClient {
  /** Results are in the same order as `packages`. Never throws because OSV is down; those packages come back unchecked. */
  queryPackages(packages: PackageVersion[]): Promise<PackageCheck[]>;
}

export interface OsvClientOptions {
  fetch?: typeof globalThis.fetch;
  baseUrl?: string;
  /** Per request, including reading the answer. */
  timeoutMs?: number;
  /** Tries per request, the first one included. */
  attempts?: number;
  /** Wait before the 2nd try; doubled before each later one. */
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Most requests for one batch, pages included, so a response that always has "more" can't keep a scan busy forever. */
  maxPages?: number;
}

/**
 * The most queries OSV takes in one request. Not in OSV's documentation: measured on 2026-12-13,
 * 1,000 queries worked and 1,001 got HTTP 400 "too many queries".
 */
const MAX_QUERIES_PER_REQUEST = 1000;

/** OSV responses are untrusted input (guide §13): anything not shaped like this is rejected. */
const QueryBatchResponse = z.object({
  results: z.array(
    z.object({
      vulns: z.array(z.object({ id: z.string().min(1), modified: z.string() })).optional(),
      next_page_token: z.string().min(1).optional(),
    }),
  ),
});
type QueryResult = z.infer<typeof QueryBatchResponse>["results"][number];

interface OsvQuery {
  package: { name: string; ecosystem: "npm" };
  version: string;
  page_token?: string;
}

/** A request that failed; `retry` says whether trying again could help. */
class OsvRequestError extends Error {
  constructor(
    message: string,
    readonly retry: boolean,
  ) {
    super(message);
  }
}

const UNREADABLE = "OSV sent a response DepGuard couldn't read";

const isTimeout = (error: unknown) => (error as { name?: unknown } | null)?.name === "TimeoutError";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// "\0" can't appear in a package name or version, so two different packages never share a key.
const keyOf = (p: PackageVersion) => `${p.name}\0${p.version}`;

export function createOsvClient(options: OsvClientOptions = {}): OsvClient {
  const {
    fetch = globalThis.fetch,
    baseUrl = "https://api.osv.dev",
    timeoutMs = 10_000,
    attempts = 3,
    backoffMs = 1_000,
    sleep = wait,
    maxPages = 20,
  } = options;
  const url = `${baseUrl}/v1/querybatch`;
  const tooSlow = `OSV did not answer in time (limit ${timeoutMs / 1000} s)`;

  async function post(queries: OsvQuery[]): Promise<QueryResult[]> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ queries }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new OsvRequestError(isTimeout(error) ? tooSlow : "Could not reach OSV", true);
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      // 429 and 5xx are OSV being busy or down. Other statuses mean OSV refused this request,
      // and sending the same request again would get the same answer.
      const retry = response.status === 429 || response.status >= 500;
      throw new OsvRequestError(`OSV answered HTTP ${response.status}`, retry);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new OsvRequestError(isTimeout(error) ? tooSlow : UNREADABLE, true);
    }
    const parsed = QueryBatchResponse.safeParse(body);
    if (!parsed.success || parsed.data.results.length !== queries.length) throw new OsvRequestError(UNREADABLE, true);
    return parsed.data.results;
  }

  async function postWithRetry(queries: OsvQuery[]): Promise<QueryResult[]> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await post(queries);
      } catch (error) {
        if (!(error instanceof OsvRequestError) || !error.retry || attempt >= attempts) throw error;
        await sleep(backoffMs * 2 ** (attempt - 1));
      }
    }
  }

  /** Up to MAX_QUERIES_PER_REQUEST distinct packages, with every page of their results. */
  async function queryChunk(chunk: PackageVersion[]): Promise<PackageCheck[]> {
    const found: VulnerabilityRef[][] = chunk.map(() => []);
    const failed = new Map<number, string>();
    let pending: { index: number; pageToken?: string }[] = chunk.map((_, index) => ({ index }));

    for (let page = 1; pending.length > 0; page++) {
      if (page > maxPages) {
        for (const { index } of pending) failed.set(index, `OSV kept sending more pages of results (stopped after ${maxPages})`);
        break;
      }
      // OSV's rule for more pages: send again only the queries that got a next_page_token, with the token added.
      const queries = pending.map(({ index, pageToken }): OsvQuery => {
        const { name, version } = chunk[index]!;
        return { package: { name, ecosystem: "npm" }, version, ...(pageToken ? { page_token: pageToken } : {}) };
      });

      let results: QueryResult[];
      try {
        results = await postWithRetry(queries);
      } catch (error) {
        if (!(error instanceof OsvRequestError)) throw error;
        // Earlier pages alone don't make a package checked: its other advisories are unknown.
        for (const { index } of pending) failed.set(index, error.message);
        break;
      }

      const next: typeof pending = [];
      results.forEach((result, i) => {
        const { index } = pending[i]!;
        found[index]!.push(...(result.vulns ?? []));
        if (result.next_page_token) next.push({ index, pageToken: result.next_page_token });
      });
      pending = next;
    }

    return chunk.map((_, i): PackageCheck => {
      const reason = failed.get(i);
      return reason === undefined ? { checked: true, vulnerabilities: found[i]! } : { checked: false, reason };
    });
  }

  return {
    async queryPackages(packages) {
      // A lockfile often has the same name and version at several paths; OSV is asked once.
      const unique = new Map<string, PackageVersion>();
      for (const p of packages) if (!unique.has(keyOf(p))) unique.set(keyOf(p), { name: p.name, version: p.version });
      const list = [...unique.values()];

      // One batch at a time: a large lockfile is a handful of requests, and OSV isn't flooded.
      const checks = new Map<string, PackageCheck>();
      for (let start = 0; start < list.length; start += MAX_QUERIES_PER_REQUEST) {
        const chunk = list.slice(start, start + MAX_QUERIES_PER_REQUEST);
        const results = await queryChunk(chunk);
        chunk.forEach((p, i) => checks.set(keyOf(p), results[i]!));
      }
      return packages.map((p) => checks.get(keyOf(p))!);
    },
  };
}
