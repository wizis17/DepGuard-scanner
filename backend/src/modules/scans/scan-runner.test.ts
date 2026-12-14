import { describe, expect, it } from "vitest";
import type { AdvisoryCache } from "../osv/advisory-cache.js";
import type { PackageCheck, PackageVersion, RecordLookup, VulnerabilityRef } from "../osv/osv-client.js";
import type { PackageToCheck, ScanRunStore, UncheckedPackage } from "./scan-run-store.js";
import { createScanRunner } from "./scan-runner.js";

type Status = "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED";

/** One scan held in memory, recording what the runner did to it. */
function memoryScan(dependencies: PackageToCheck[], { skippedCount = 0, status = "PENDING" as Status } = {}) {
  const scan = { status, started: false, finished: false, errorMessage: null as string | null, unchecked: [] as UncheckedPackage[] };
  const store: ScanRunStore = {
    async start(id) {
      if (id !== "scan-1" || scan.status !== "PENDING") return null;
      scan.status = "RUNNING";
      scan.started = true;
      return { dependencies: dependencies.map((d) => ({ ...d })), skippedCount };
    },
    async finish(_id, outcome) {
      scan.status = outcome.status;
      scan.unchecked = outcome.unchecked;
      scan.finished = true;
    },
    async fail(_id, errorMessage) {
      scan.status = "FAILED";
      scan.errorMessage = errorMessage;
      scan.finished = true;
    },
  };
  return { scan, store };
}

const pkg = (id: string, name: string, version = "1.0.0"): PackageToCheck => ({ id, name, version });
const vuln = (id: string): VulnerabilityRef => ({ id, modified: "2026-01-01T00:00:00Z" });
const record = (id: string): RecordLookup => ({ ok: true, record: { id, modified: "2026-01-01T00:00:00Z" } });

/** OSV answers by package name; anything not listed has no advisories. */
function fakeOsv(answers: Record<string, PackageCheck> = {}, onQuery: () => void = () => {}) {
  const asked: PackageVersion[][] = [];
  return {
    asked,
    async queryPackages(packages: PackageVersion[]) {
      onQuery();
      asked.push(packages);
      return packages.map((p) => answers[p.name] ?? { checked: true as const, vulnerabilities: [] });
    },
  };
}

/** Every advisory record is found unless listed in `missing`. */
function fakeAdvisories(missing: Record<string, string> = {}): AdvisoryCache {
  return {
    async load(refs) {
      return new Map(refs.map(({ id }) => [id, missing[id] ? { ok: false, reason: missing[id]! } : record(id)]));
    },
  };
}

const quietLog = () => {};

describe("scan run", () => {
  it("checks every package with OSV while the scan shows as running, then completes it", async () => {
    const { scan, store } = memoryScan([pkg("d1", "lodash", "4.17.20"), pkg("d2", "ms", "2.0.0")]);
    let statusDuringLookup: Status | undefined;
    const osv = fakeOsv({ lodash: { checked: true, vulnerabilities: [vuln("GHSA-1")] } }, () => (statusDuringLookup = scan.status));

    const result = await createScanRunner({ store, osv, advisories: fakeAdvisories(), logError: quietLog }).run("scan-1");

    expect(statusDuringLookup).toBe("RUNNING");
    // (The OSV client sends only name and version; the row ids it is also handed never leave DepGuard.)
    expect(osv.asked.map((batch) => batch.map(({ name, version }) => `${name}@${version}`))).toEqual([["lodash@4.17.20", "ms@2.0.0"]]);
    expect(result).toBe("COMPLETED");
    expect(scan).toMatchObject({ status: "COMPLETED", unchecked: [] });
  });

  it("marks the scan partial and gives OSV's reason for each package it couldn't check", async () => {
    const { scan, store } = memoryScan([pkg("d1", "a"), pkg("d2", "b"), pkg("d3", "c")]);
    const osv = fakeOsv({
      a: { checked: false, reason: "OSV answered HTTP 503" },
      c: { checked: false, reason: "OSV did not answer in time (limit 10 s)" },
    });

    const result = await createScanRunner({ store, osv, advisories: fakeAdvisories(), logError: quietLog }).run("scan-1");

    expect(result).toBe("PARTIAL");
    expect(scan.unchecked).toEqual([
      { dependencyId: "d1", reason: "OSV answered HTTP 503" },
      { dependencyId: "d3", reason: "OSV did not answer in time (limit 10 s)" },
    ]);
  });

  it("counts a package as not checked when one of its advisories couldn't be fetched", async () => {
    const { scan, store } = memoryScan([pkg("d1", "lodash"), pkg("d2", "ms")]);
    const osv = fakeOsv({
      lodash: { checked: true, vulnerabilities: [vuln("GHSA-ok"), vuln("GHSA-down")] },
      ms: { checked: true, vulnerabilities: [vuln("GHSA-ok")] },
    });
    const advisories = fakeAdvisories({ "GHSA-down": "OSV answered HTTP 503" });

    const result = await createScanRunner({ store, osv, advisories, logError: quietLog }).run("scan-1");

    expect(result).toBe("PARTIAL");
    expect(scan.unchecked).toEqual([{ dependencyId: "d1", reason: "Advisory GHSA-down couldn't be fetched: OSV answered HTTP 503" }]);
  });

  it("marks the scan partial when the upload skipped lockfile entries, although OSV checked everything", async () => {
    const { scan, store } = memoryScan([pkg("d1", "a")], { skippedCount: 1 });

    const result = await createScanRunner({ store, osv: fakeOsv(), advisories: fakeAdvisories(), logError: quietLog }).run("scan-1");

    expect(result).toBe("PARTIAL");
    expect(scan.unchecked).toEqual([]);
  });

  it("fails a scan with no packages to check, without asking OSV", async () => {
    const { scan, store } = memoryScan([], { skippedCount: 2 });
    const osv = fakeOsv();

    const result = await createScanRunner({ store, osv, advisories: fakeAdvisories(), logError: quietLog }).run("scan-1");

    expect(result).toBe("FAILED");
    expect(osv.asked).toEqual([]);
    expect(scan).toMatchObject({ status: "FAILED", errorMessage: expect.stringMatching(/no packages/) });
  });

  it("fails the scan with a message that's safe to show when something unexpected breaks, and logs the error", async () => {
    const { scan, store } = memoryScan([pkg("d1", "a")]);
    const broken = new Error("connect ECONNREFUSED 10.0.0.5:5432");
    const osv = { queryPackages: async () => Promise.reject(broken) };
    const logged: unknown[] = [];

    const result = await createScanRunner({ store, osv, advisories: fakeAdvisories(), logError: (e) => logged.push(e) }).run("scan-1");

    expect(result).toBe("FAILED");
    expect(scan.status).toBe("FAILED");
    expect(scan.errorMessage).toMatch(/try again/i);
    expect(scan.errorMessage).not.toContain("10.0.0.5");
    expect(logged).toEqual([broken]);
  });

  it("leaves alone a scan that isn't waiting to run (already running or finished, or unknown)", async () => {
    const { scan, store } = memoryScan([pkg("d1", "a")], { status: "RUNNING" });
    const osv = fakeOsv();
    const runner = createScanRunner({ store, osv, advisories: fakeAdvisories(), logError: quietLog });

    expect(await runner.run("scan-1")).toBeNull();
    expect(await runner.run("unknown")).toBeNull();
    expect(osv.asked).toEqual([]);
    expect(scan).toMatchObject({ status: "RUNNING", finished: false });
  });
});
