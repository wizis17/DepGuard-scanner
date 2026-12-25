import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import type request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createAdvisoryCache } from "../../modules/osv/advisory-cache.js";
import { createOsvClient, type PackageVersion } from "../../modules/osv/osv-client.js";
import { createPrismaAdvisoryStore } from "../../modules/osv/prisma-advisory-store.js";
import { createPrismaScanRunStore } from "../../modules/scans/prisma-scan-run-store.js";
import { createScanRunner } from "../../modules/scans/scan-runner.js";
import { createDbApp } from "../db-app.js";
import { createMemoryAdvisoryStore } from "../memory-advisory-store.js";
import { connectTestDb, testDatabaseUrl } from "../test-db.js";

const url = testDatabaseUrl();
const ADVISORY = `TEST-${randomUUID().slice(0, 8)}`;
const MODIFIED = "2026-01-01T00:00:00Z";
const record = {
  id: ADVISORY,
  modified: MODIFIED,
  affected: [{ package: { name: "ms", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "2.0.0" }] }] }],
};
const send = (res: Parameters<RequestListener>[1], body: unknown) => void res.setHeader("content-type", "application/json").end(JSON.stringify(body));

/** OSV as it should be: ms 1.0.0 has one advisory, everything else none. */
const healthy: RequestListener = (req, res) => {
  if (req.method === "GET") return send(res, record);
  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    const { queries } = JSON.parse(text) as { queries: { package: { name: string } }[] };
    send(res, { results: queries.map((q) => (q.package.name === "ms" ? { vulns: [{ id: ADVISORY, modified: MODIFIED }] } : {})) });
  });
};
const silent: RequestListener = () => {};
const stalls: RequestListener = (_req, res) => void res.writeHead(200, { "content-type": "application/json" }).write('{"results":[');

// A real HTTP server in OSV's place, so the time limit is tested on real connections.
describe.skipIf(!url)("a scan while OSV is down (real database and connections, tracker 14.3)", () => {
  let prisma: PrismaClient;
  let built: ReturnType<typeof createDbApp>;
  let alice: { agent: request.Agent; id: string };
  let server: Server;
  let osv: RequestListener = healthy;

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    built = createDbApp(prisma);
    alice = await built.signUp("alice");
    server = createServer((req, res) => osv(req, res));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterEach(() => prisma.vulnerability.deleteMany({ where: { osvId: ADVISORY, findings: { none: {} } } }));
  afterAll(async () => {
    server?.closeAllConnections();
    server?.close();
    if (!prisma) return;
    await built?.cleanUp();
    await prisma.vulnerability.deleteMany({ where: { osvId: ADVISORY } });
    await prisma.$disconnect();
  });

  /** Runs a queued scan as the server does, with a short time limit. */
  async function run(scanId: string) {
    const client = createOsvClient({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, timeoutMs: 150, attempts: 2, backoffMs: 1 });
    const errors: unknown[] = [];
    const runner = createScanRunner({
      store: createPrismaScanRunStore(prisma),
      osv: client,
      advisories: createAdvisoryCache({ osv: client, store: createPrismaAdvisoryStore(prisma) }),
      logError: (error) => errors.push(error),
    });
    await runner.run(scanId);
    expect(errors).toEqual([]);
    return (await alice.agent.get(`/api/scans/${scanId}`).expect(200)).body.scan;
  }
  async function upload() {
    const project = (await alice.agent.post("/api/projects").send({ name: "shop" }).expect(201)).body.project.id;
    const lockfile = { lockfileVersion: 3, packages: { "": {}, "node_modules/ms": { version: "1.0.0" }, "node_modules/qs": { version: "6.13.0" } } };
    const res = await alice.agent.post(`/api/projects/${project}/scans`).attach("lockfile", Buffer.from(JSON.stringify(lockfile)), "package-lock.json").expect(202);
    return res.body.scan.id as string;
  }

  it.each([
    ["never answers", silent],
    ["starts an answer and stalls", stalls],
    ["answers with a web page", ((_req, res) => void res.end("<html>Bad gateway</html>")) as RequestListener],
    ["cuts the connection", ((req) => void req.socket.destroy()) as RequestListener],
  ])("ends as partial with every package unchecked when OSV %s, never as clean", async (_what, behaviour) => {
    osv = behaviour;
    expect(await run(await upload())).toMatchObject({ status: "PARTIAL", findingCount: 0, packages: { total: 2, unchecked: 2 } });
  });

  it("keeps the package unchecked when only the advisory itself can't be had", async () => {
    osv = (req, res) => (req.method === "GET" ? silent(req, res) : healthy(req, res));
    const id = await upload();
    expect(await run(id)).toMatchObject({ status: "PARTIAL", findingCount: 0, packages: { total: 2, unchecked: 1 } });
    const packages = (await alice.agent.get(`/api/scans/${id}/dependencies`).expect(200)).body.dependencies as { name: string; uncheckedReason: string | null }[];
    expect(packages.find((p) => p.name === "ms")?.uncheckedReason).toMatch(new RegExp(`${ADVISORY}.*did not answer in time`));
    expect(packages.find((p) => p.name === "qs")?.uncheckedReason).toBeNull();
  });

  it("finds the advisory with Scan again once OSV is back", async () => {
    osv = silent;
    const first = await upload();
    await run(first);

    osv = healthy;
    const again = (await alice.agent.post(`/api/scans/${first}/rescan`).expect(202)).body.scan.id as string;
    expect(await run(again)).toMatchObject({ status: "COMPLETED", findingCount: 1, packages: { total: 2, unchecked: 0 } });
  });
});

// With a made-up clock: every try is 10 s of waiting plus the pauses in between, 33 s for 3 tries.
describe("how long an OSV that doesn't answer can keep a scan busy (tracker 14.3)", () => {
  function slowOsv() {
    let clock = 0;
    let requests = 0;
    const options = {
      now: () => clock,
      sleep: async (ms: number) => void (clock += ms),
      fetch: async () => {
        requests++;
        clock += 10_000;
        throw new DOMException("too slow", "TimeoutError");
      },
    };
    return { options, minutes: () => clock / 60_000, requests: () => requests };
  }
  const STOPPED = "OSV took too long, so DepGuard stopped asking after 2 minutes";

  it("stops asking about packages after 2 minutes; the rest count as unchecked, with the reason", async () => {
    const slow = slowOsv();
    const packages: PackageVersion[] = Array.from({ length: 100_000 }, (_, i) => ({ name: `p${i}`, version: "1.0.0" }));

    const checks = await createOsvClient(slow.options).queryPackages(packages);

    expect(slow.minutes()).toBeLessThan(3);
    expect(checks).toHaveLength(100_000);
    expect(checks.every((c) => !c.checked)).toBe(true);
    expect(checks.at(-1)).toEqual({ checked: false, reason: STOPPED });
  });

  it("stops fetching advisories after 2 minutes, and says so for the ones it didn't get", async () => {
    const slow = slowOsv();
    const refs = Array.from({ length: 1000 }, (_, i) => ({ id: `GHSA-${i}`, modified: MODIFIED }));

    const cache = createAdvisoryCache({ osv: createOsvClient(slow.options), store: createMemoryAdvisoryStore(), now: slow.options.now, concurrency: 1 });
    const found = await cache.load(refs);

    expect(slow.minutes()).toBeLessThan(3);
    expect(found.size).toBe(1000);
    expect(found.get("GHSA-999")).toEqual({ ok: false, reason: STOPPED });
  });

  it("keeps the advisories it got before the time was up, so Scan again goes on from there", async () => {
    let clock = 0;
    const store = createMemoryAdvisoryStore();
    const osv = { getVulnerability: async (id: string) => ((clock += 50_000), { ok: true as const, record: { id, modified: MODIFIED } }) };
    const refs = ["A", "B", "C", "D", "E"].map((id) => ({ id, modified: MODIFIED }));

    const found = await createAdvisoryCache({ osv, store, now: () => clock, concurrency: 1 }).load(refs);

    expect([...found].filter(([, r]) => r.ok).map(([id]) => id)).toEqual(["A", "B", "C"]);
    expect((await store.findMany(["A", "B", "C", "D", "E"])).map((a) => a.osvId).sort()).toEqual(["A", "B", "C"]);
  });
});
