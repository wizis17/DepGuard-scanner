import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

/** Real npm output: debug 2.6.9 (needs ms 2.0.0), lodash 4.17.20 and @types/ms 0.7.34 are direct. */
const NPM_BASIC = readFileSync(new URL("../../../../test-fixtures/npm-basic/package-lock.json", import.meta.url));

/** The report data of the in-memory store, which the route tests use (tracker 13.2). */
describe("scan report data (memory store, tracker 13.2)", () => {
  it("gives the scan, its findings with aliases and the suggested fix, and the packages it couldn't check", async () => {
    const built = await aliceAndBob();
    const project = await createProject(built.alice);
    const scanId = (await built.alice.post(`/api/projects/${project.id}/scans`).attach("lockfile", NPM_BASIC, "package-lock.json").expect(202)).body.scan.id as string;
    built.projects.finishScan(scanId, {
      status: "PARTIAL",
      findings: [
        { packageName: "lodash", version: "4.17.20", osvId: "GHSA-lodash", severity: "MEDIUM", summary: null, affectedRange: "<4.17.21", fixedVersion: "4.17.21" },
        { packageName: "ms", version: "2.0.0", osvId: "GHSA-ms", severity: "HIGH", summary: "ReDoS in ms", affectedRange: "<2.0.1", fixedVersion: "2.0.1", aliases: ["CVE-2017-20162"] },
      ],
      unchecked: ["@types/ms"],
    });
    const alice = (await built.alice.get("/api/auth/me").expect(200)).body.user.id as string;
    const bob = (await built.bob.get("/api/auth/me").expect(200)).body.user.id as string;

    const report = await built.projects.scans.getReport(scanId, alice);

    expect(report?.scan).toMatchObject({ id: scanId, status: "PARTIAL", projectName: "shop-api", findingCount: 2 });
    // The results table's order: most severe first.
    expect(report?.findings.map((f) => f.osvId)).toEqual(["GHSA-ms", "GHSA-lodash"]);
    expect(report?.findings[0]).toMatchObject({
      packageName: "ms",
      via: ["debug", "ms"],
      aliases: ["CVE-2017-20162"],
      remediation: { kind: "override", parent: "debug", override: '"overrides": { "debug": { "ms": "2.0.1" } }', command: "npm install" },
    });
    expect(report?.findings[1]).toMatchObject({ aliases: [], remediation: { kind: "upgrade", command: "npm install lodash@4.17.21" } });
    expect(report?.unchecked).toEqual([{ name: "@types/ms", version: "0.7.34", reason: "OSV answered HTTP 503" }]);

    expect(await built.projects.scans.getReport(scanId, bob)).toBeNull();
    expect(await built.projects.scans.getReport(randomUUID(), alice)).toBeNull();
  });
});
