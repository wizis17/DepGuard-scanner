import { readFileSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
const LOCKFILE = Buffer.from(JSON.stringify({ name: "shop-api", lockfileVersion: 3, packages: {} }));
const fixture = (path: string) => readFileSync(new URL(`../../../../test-fixtures/${path}`, import.meta.url));
/** Real npm output: 4 packages, 3 of them direct (hand-checked in parser/lockfile.test.ts). */
const NPM_BASIC = fixture("npm-basic/package-lock.json");
/** Real npm 6 output (lockfile v1): 6 packages, 5 of them direct according to its package.json. */
const NPM_V1 = { lockfile: fixture("npm-v1/package-lock.json"), manifest: fixture("npm-v1/package.json") };
const { lockfileV1WithoutManifest: V1_RULE } = JSON.parse(fixture("upload-checks.json").toString("utf8")) as {
  lockfileV1WithoutManifest: { field: string; message: string };
};
const MANIFEST = Buffer.from(JSON.stringify({ name: "shop-api", dependencies: {} }));
const MB = 1024 * 1024;

/** A valid lockfile of exactly `bytes` bytes. */
function jsonOfSize(bytes: number) {
  const [head, tail] = ['{"lockfileVersion":3,"packages":{},"padding":"', '"}'];
  return Buffer.from(head + "x".repeat(bytes - head.length - tail.length) + tail);
}

const scansUrl = (projectId: string) => `/api/projects/${projectId}/scans`;

async function scansOf(agent: request.Agent, projectId: string) {
  const res = await agent.get(`/api/projects/${projectId}`).expect(200);
  return res.body.project.scans as unknown[];
}

describe("POST /api/projects/:projectId/scans", () => {
  it("returns 401 without a session", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post(scansUrl(UNKNOWN_ID)).attach("lockfile", LOCKFILE, "package-lock.json");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in required" });
  });

  it("accepts a lockfile, queues a scan, starts it and returns 202", async () => {
    const { alice, started } = await aliceAndBob();
    const project = await createProject(alice);

    const res = await alice.post(scansUrl(project.id)).attach("lockfile", LOCKFILE, "package-lock.json");

    expect(res.status).toBe(202);
    expect(res.body).toEqual({
      scan: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        status: "PENDING",
        sourceFileName: "package-lock.json",
        createdAt: expect.any(String),
        completedAt: null,
        findingCount: 0,
        source: null,
      },
      inventory: { packages: 0, direct: 0, skipped: [] },
      warnings: [],
    });
    expect(await scansOf(alice, project.id)).toEqual([res.body.scan]);
    // The scan runs in the background (D36); the upload doesn't wait for it.
    expect(started).toEqual([res.body.scan.id]);
    const list = await alice.get("/api/projects");
    expect(list.body.projects[0].lastScanAt).toBe(res.body.scan.createdAt);
  });

  it("reads the lockfile and saves every package with the scan (tracker 7.1)", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);

    const res = await alice.post(scansUrl(project.id)).attach("lockfile", NPM_BASIC, "package-lock.json");

    expect(res.status).toBe(202);
    expect(res.body.inventory).toEqual({ packages: 4, direct: 3, skipped: [] });
    const deps = await alice.get(`/api/scans/${res.body.scan.id}/dependencies`).expect(200);
    const id = expect.stringMatching(/^[0-9a-f-]{36}$/);
    expect(deps.body).toEqual({
      dependencies: [
        { id, name: "@types/ms", version: "0.7.34", isDirect: true, isDev: true, path: "node_modules/@types/ms", uncheckedReason: null },
        { id, name: "debug", version: "2.6.9", isDirect: true, isDev: false, path: "node_modules/debug", uncheckedReason: null },
        { id, name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash", uncheckedReason: null },
        { id, name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/ms", uncheckedReason: null },
      ],
    });
  });

  it("reads a lockfile v1 with its package.json (tracker 7.3)", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);

    const res = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", NPM_V1.lockfile, "package-lock.json")
      .attach("manifest", NPM_V1.manifest, "package.json");

    expect(res.status).toBe(202);
    expect(res.body.inventory).toEqual({ packages: 6, direct: 5, skipped: [] });
  });

  it("still queues the scan when package.json and the lockfile don't match, and says how (tracker 8.2)", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);

    const res = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", fixture("npm-out-of-sync/package-lock.json"), "package-lock.json")
      .attach("manifest", fixture("npm-out-of-sync/package.json"), "package.json");

    expect(res.status).toBe(202);
    expect(res.body.warnings.map((w: { package: string }) => w.package)).toEqual(["debug", "express", "lodash", "ms"]);
    expect(res.body.warnings[1].message).toBe("\"express\" is in package.json but not in the lockfile, so it wasn't scanned.");
  });

  it("keeps the skipped entries and package.json warnings with the scan, so the scan run can report them (tracker 9.3)", async () => {
    const { alice, projects } = await aliceAndBob();
    const project = await createProject(alice);

    const edgeCases = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", fixture("npm-edge-cases/package-lock.json"), "package-lock.json")
      .attach("manifest", fixture("npm-edge-cases/package.json"), "package.json");
    const outOfSync = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", fixture("npm-out-of-sync/package-lock.json"), "package-lock.json")
      .attach("manifest", fixture("npm-out-of-sync/package.json"), "package.json");

    expect(projects.savedScan(edgeCases.body.scan.id)).toMatchObject({
      skipped: [{ path: "node_modules/is-number", reason: "not from the npm registry" }],
      warnings: [],
    });
    const saved = projects.savedScan(outOfSync.body.scan.id);
    expect(saved?.skipped).toEqual([]);
    expect(saved?.warnings.map((w) => w.package)).toEqual(["debug", "express", "lodash", "ms"]);
    expect(saved?.warnings).toEqual(outOfSync.body.warnings);
  });

  it("gives no warnings for a matching pair, or for a lockfile alone", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);

    const both = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", NPM_BASIC, "package-lock.json")
      .attach("manifest", fixture("npm-basic/package.json"), "package.json");
    const alone = await alice.post(scansUrl(project.id)).attach("lockfile", NPM_BASIC, "package-lock.json");

    expect(both.body.warnings).toEqual([]);
    expect(alone.body.warnings).toEqual([]);
  });

  it("asks for package.json with a lockfile v1, and queues nothing", async () => {
    const { alice, started } = await aliceAndBob();
    const project = await createProject(alice);

    const res = await alice.post(scansUrl(project.id)).attach("lockfile", NPM_V1.lockfile, "package-lock.json");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid input", details: [{ field: V1_RULE.field, message: V1_RULE.message }] });
    expect(await scansOf(alice, project.id)).toEqual([]);
    expect(started).toEqual([]);
  });

  it("returns 400, not 500, for a lockfile v1 nested too deeply to read, and queues nothing", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const depth = 20_000; // under 1 MB of JSON
    const bomb =
      '{"lockfileVersion":1,"dependencies":' +
      Array.from({ length: depth }, (_, i) => `{"p${i}":{"version":"1.0.0","dependencies":`).join("") +
      "{}" +
      "}}".repeat(depth) +
      "}";

    const res = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", Buffer.from(bomb), "package-lock.json")
      .attach("manifest", MANIFEST, "package.json");

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: "lockfile", message: "This lockfile is nested too deeply to read." }]);
    expect(await scansOf(alice, project.id)).toEqual([]);
  });

  it("reports lockfile entries it could not read instead of hiding them (guide D8)", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const lockfile = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { dependencies: { ok: "1.0.0", broken: "*" } },
        "node_modules/ok": { version: "1.0.0" },
        "node_modules/broken": { resolved: "https://registry.npmjs.org/broken/-/broken.tgz" },
      },
    });

    const res = await alice.post(scansUrl(project.id)).attach("lockfile", Buffer.from(lockfile), "package-lock.json");

    expect(res.status).toBe(202);
    expect(res.body.inventory).toEqual({
      packages: 1,
      direct: 1,
      skipped: [{ path: "node_modules/broken", reason: "missing version" }],
    });
  });

  it("accepts a lockfile together with package.json", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", LOCKFILE, "package-lock.json")
      .attach("manifest", MANIFEST, "package.json");
    expect(res.status).toBe(202);
  });

  it("records only the file name, not the path some browsers send", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice.post(scansUrl(project.id)).attach("lockfile", LOCKFILE, "C:\\fakepath\\shop lock ✓.json");
    expect(res.status).toBe(202);
    expect(res.body.scan.sourceFileName).toBe("shop lock ✓.json");
  });

  it("returns the same 404 for another user's project and for an unknown id, and queues nothing", async () => {
    const { alice, bob, started } = await aliceAndBob();
    const project = await createProject(alice);

    for (const id of [project.id, UNKNOWN_ID, "not-a-uuid"]) {
      const res = await bob.post(scansUrl(id)).attach("lockfile", LOCKFILE, "package-lock.json");
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
    expect(await scansOf(alice, project.id)).toEqual([]);
    expect(started).toEqual([]);
  });

  it("checks ownership before reading the upload (404, not 413, for someone else's project)", async () => {
    const { alice, bob } = await aliceAndBob();
    const project = await createProject(alice);
    // supertest sends "Connection: close", as the Vite proxy does: the body must be read and
    // discarded before the 404, or Node closes the socket mid-upload and the client sees a reset.
    const res = await bob.post(scansUrl(project.id)).attach("lockfile", jsonOfSize(5 * MB + 1), "package-lock.json");
    expect(res.status).toBe(404);
  });

  it("returns 401, not a dropped connection, for a large upload without a session", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post(scansUrl(UNKNOWN_ID)).attach("lockfile", jsonOfSize(2 * MB), "package-lock.json");
    expect(res.status).toBe(401);
  });

  it("returns 400 when no lockfile is sent", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);

    for (const req of [
      alice.post(scansUrl(project.id)).send({}),
      alice.post(scansUrl(project.id)).attach("manifest", MANIFEST, "package.json"),
    ]) {
      const res = await req;
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: "Invalid input",
        details: [{ field: "lockfile", message: "Choose your package-lock.json file." }],
      });
    }
  });

  it("returns 400 for a file that is not .json, and queues nothing", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice.post(scansUrl(project.id)).attach("lockfile", LOCKFILE, "package-lock.txt");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "Invalid input",
      details: [{ field: "lockfile", message: "Only .json files can be uploaded." }],
    });
    expect(await scansOf(alice, project.id)).toEqual([]);
  });

  it("reports a problem with each file separately", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", Buffer.from("[]"), "package-lock.json")
      .attach("manifest", Buffer.from('{"name": "shop",}'), "package.json");

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { field: "lockfile", message: "This file must contain a JSON object, like the files npm writes." },
      {
        field: "manifest",
        message: 'This file isn\'t valid JSON (line 1: unexpected "}"). Fix it, or remove it to scan the lockfile alone.',
      },
    ]);
    expect(await scansOf(alice, project.id)).toEqual([]);
  });

  it("rejects a package.json chosen as the lockfile, and queues nothing", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice.post(scansUrl(project.id)).attach("lockfile", MANIFEST, "package.json");

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { field: "lockfile", message: "This is a package.json, not a package-lock.json. Choose package-lock.json here." },
    ]);
    expect(await scansOf(alice, project.id)).toEqual([]);
  });

  it("accepts a file of exactly 5 MB", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice.post(scansUrl(project.id)).attach("lockfile", jsonOfSize(5 * MB), "package-lock.json");
    expect(res.status).toBe(202);
  });

  it("returns 413 for a file over 5 MB, and queues nothing", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice
      .post(scansUrl(project.id))
      .attach("lockfile", LOCKFILE, "package-lock.json")
      .attach("manifest", jsonOfSize(5 * MB + 1), "package.json");

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: "File too large",
      details: [{ field: "manifest", message: "This file is over the 5 MB limit." }],
    });
    expect(await scansOf(alice, project.id)).toEqual([]);
  });

  it.each([
    ["a file under another name", (r: request.Test) => r.attach("file", LOCKFILE, "package-lock.json"), "file"],
    [
      "two lockfiles",
      (r: request.Test) => r.attach("lockfile", LOCKFILE, "a.json").attach("lockfile", LOCKFILE, "b.json"),
      "lockfile",
    ],
  ])("returns 400 for %s", async (_label, build, field) => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await build(alice.post(scansUrl(project.id)));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "Invalid input",
      details: [{ field, message: "Send one package-lock.json (lockfile) and at most one package.json (manifest)." }],
    });
    expect(await scansOf(alice, project.id)).toEqual([]);
  });

  it("returns 400 when text fields are sent along with the files", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice.post(scansUrl(project.id)).field("note", "hi").attach("lockfile", LOCKFILE, "package-lock.json");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "Invalid input",
      details: [{ field: "body", message: "Send files only." }],
    });
  });

  it("returns 400 for a broken multipart body", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);
    const res = await alice
      .post(scansUrl(project.id))
      .set("Content-Type", "multipart/form-data; boundary=xyz")
      .send('--xyz\r\nContent-Disposition: form-data; name="lockfile"; filename="package-lock.json"\r\n\r\n{"a":');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "Invalid input",
      details: [{ field: "body", message: "The upload was incomplete. Try again." }],
    });
  });
});
