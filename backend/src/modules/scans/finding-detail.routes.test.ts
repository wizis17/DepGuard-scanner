import { readFileSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
/** Real npm output: debug 2.6.9 (needs ms 2.0.0), lodash 4.17.20 and @types/ms 0.7.34 are direct. */
const NPM_BASIC = readFileSync(new URL("../../../../test-fixtures/npm-basic/package-lock.json", import.meta.url));

type Built = Awaited<ReturnType<typeof aliceAndBob>>;

/** npm-basic scanned, with a finding on the transitive ms and one on the direct lodash. */
async function scanWithFindings(built: Built) {
  const project = await createProject(built.alice);
  const res = await built.alice.post(`/api/projects/${project.id}/scans`).attach("lockfile", NPM_BASIC, "package-lock.json").expect(202);
  const scanId = res.body.scan.id as string;
  built.projects.finishScan(scanId, {
    status: "COMPLETED",
    findings: [
      {
        packageName: "ms",
        version: "2.0.0",
        osvId: "GHSA-ms",
        severity: "HIGH",
        summary: "ReDoS in ms",
        affectedRange: "<2.0.1",
        fixedVersion: "2.0.1",
        aliases: ["CVE-2017-20162"],
        severitySource: "github",
        cvssScore: 7.5,
        cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H",
        references: [{ type: "ADVISORY", url: "https://github.com/advisories/GHSA-ms" }],
      },
      { packageName: "lodash", version: "4.17.20", osvId: "GHSA-lodash", severity: "MEDIUM", summary: null, affectedRange: "<4.17.21", fixedVersion: "4.17.21" },
    ],
  });
  const findings = (await built.alice.get(`/api/scans/${scanId}/findings`).expect(200)).body.findings as { id: string; osvId: string }[];
  const idOf = (osvId: string) => findings.find((f) => f.osvId === osvId)!.id;
  return { scanId, idOf, findings };
}

describe("GET /api/findings/:findingId (tracker 12.2)", () => {
  it("gives the finding with its advisory, severity source, fix and the ways the package gets into the project", async () => {
    const built = await aliceAndBob();
    const { scanId, idOf } = await scanWithFindings(built);

    const res = await built.alice.get(`/api/findings/${idOf("GHSA-ms")}`).expect(200);

    expect(res.body.finding).toEqual({
      id: idOf("GHSA-ms"),
      scanId,
      severity: "HIGH",
      packageName: "ms",
      version: "2.0.0",
      isDirect: false,
      isDev: false,
      path: "node_modules/ms",
      osvId: "GHSA-ms",
      summary: "ReDoS in ms",
      affectedRange: "<2.0.1",
      fixedVersion: "2.0.1",
      via: ["debug", "ms"],
      aliases: ["CVE-2017-20162"],
      severitySource: "github",
      cvssScore: 7.5,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H",
      advisoryUrl: "https://osv.dev/vulnerability/GHSA-ms",
      references: [{ type: "ADVISORY", url: "https://github.com/advisories/GHSA-ms" }],
      paths: [
        [
          { kind: "project" },
          { kind: "package", name: "debug", version: "2.6.9" },
          { kind: "package", name: "ms", version: "2.0.0" },
        ],
      ],
      morePaths: false,
      pathsRecorded: true,
      remediation: { kind: "override", packageName: "ms", fixedVersion: "2.0.1", parent: "debug", override: '"overrides": { "debug": { "ms": "2.0.1" } }', command: "npm install" },
    });
  });

  it("suggests the upgrade command for a direct package (tracker 13.1)", async () => {
    const built = await aliceAndBob();
    const { idOf } = await scanWithFindings(built);

    const res = await built.alice.get(`/api/findings/${idOf("GHSA-lodash")}`).expect(200);

    expect(res.body.finding.remediation).toEqual({ kind: "upgrade", packageName: "lodash", fixedVersion: "4.17.21", command: "npm install lodash@4.17.21" });
  });

  it("needs a session, and gives the same 404 for another user's finding, an unknown id and a non-UUID", async () => {
    const built = await aliceAndBob();
    const { idOf } = await scanWithFindings(built);

    expect((await request(buildTestApp().app).get(`/api/findings/${idOf("GHSA-ms")}`)).status).toBe(401);
    for (const id of [idOf("GHSA-ms"), UNKNOWN_ID, "not-a-uuid"]) {
      const res = await built.bob.get(`/api/findings/${id}`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
  });
});

describe("the findings list says how each package gets in (Comes from, tracker 12.2)", () => {
  it("gives the package names of the shortest path, ending with the package itself", async () => {
    const built = await aliceAndBob();
    const { findings } = await scanWithFindings(built);

    expect(findings.map((f) => [f.osvId, (f as unknown as { via: string[] }).via])).toEqual([
      ["GHSA-ms", ["debug", "ms"]],
      ["GHSA-lodash", ["lodash"]],
    ]);
  });
});
