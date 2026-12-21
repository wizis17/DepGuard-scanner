import { readFileSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
/** Real npm output: debug 2.6.9 (needs ms 2.0.0), lodash 4.17.20 and @types/ms 0.7.34 are direct. */
const NPM_BASIC = readFileSync(new URL("../../../../test-fixtures/npm-basic/package-lock.json", import.meta.url));
const HEADER = "severity,package,version,direct,dev,advisory,aliases,summary,affected_range,fixed_version,path,suggested_fix,advisory_url";
const BAD_FORMAT = { error: "Invalid input", details: [{ field: "format", message: "Use csv or pdf." }] };
const NOT_FINISHED = { error: "The report is available once the scan has finished (completed or partial)." };

type Built = Awaited<ReturnType<typeof aliceAndBob>>;

const finding = (packageName: string, version: string, osvId: string, fixedVersion: string) => ({
  packageName,
  version,
  osvId,
  severity: "HIGH" as const,
  summary: `Advisory for ${packageName}`,
  affectedRange: `<${fixedVersion}`,
  fixedVersion,
});

/** npm-basic uploaded to a project; `finish` says how the scan run ended (undefined: still queued). */
async function uploadedScan(built: Built, finish?: "COMPLETED" | "FAILED", projectName = "shop-api") {
  const project = await createProject(built.alice, { name: projectName });
  const res = await built.alice.post(`/api/projects/${project.id}/scans`).attach("lockfile", NPM_BASIC, "package-lock.json").expect(202);
  const scanId = res.body.scan.id as string;
  if (finish === "COMPLETED") {
    built.projects.finishScan(scanId, { status: "COMPLETED", findings: [finding("ms", "2.0.0", "GHSA-ms", "2.0.1"), finding("lodash", "4.17.20", "GHSA-lodash", "4.17.21")] });
  } else if (finish === "FAILED") {
    built.projects.finishScan(scanId, { status: "FAILED", findings: [] });
  }
  return scanId;
}

/** The body as bytes, for the PDF. */
const asBuffer = (res: request.Response, done: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (chunk: Buffer) => chunks.push(chunk));
  res.on("end", () => done(null, Buffer.concat(chunks)));
};

describe("GET /api/scans/:scanId/report (tracker 13.2, guide §15)", () => {
  it("needs a session", async () => {
    const res = await request(buildTestApp().app).get(`/api/scans/${UNKNOWN_ID}/report?format=csv`);
    expect(res.status).toBe(401);
  });

  it("gives the same 404 for another user's scan, an unknown id and a non-UUID", async () => {
    const built = await aliceAndBob();
    const scanId = await uploadedScan(built, "COMPLETED");

    for (const id of [scanId, UNKNOWN_ID, "not-a-uuid"]) {
      const res = await built.bob.get(`/api/scans/${id}/report?format=csv`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
  });

  it("answers 400 unless the format is exactly csv or pdf", async () => {
    const built = await aliceAndBob();
    const scanId = await uploadedScan(built, "COMPLETED");

    for (const query of ["", "?format=xml", "?format=PDF", "?format=csv&format=pdf"]) {
      const res = await built.alice.get(`/api/scans/${scanId}/report${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body).toEqual(BAD_FORMAT);
    }
  });

  it("answers 409 while the scan is queued, and for a failed scan", async () => {
    const built = await aliceAndBob();
    const queued = await uploadedScan(built);
    const failed = await uploadedScan(built, "FAILED");

    for (const id of [queued, failed]) {
      const res = await built.alice.get(`/api/scans/${id}/report?format=pdf`);
      expect(res.status).toBe(409);
      expect(res.body).toEqual(NOT_FINISHED);
    }
  });

  it("gives the CSV as a download: a BOM, the header and one row per finding", async () => {
    const built = await aliceAndBob();
    const scanId = await uploadedScan(built, "COMPLETED");

    const res = await built.alice.get(`/api/scans/${scanId}/report?format=csv`).expect(200);

    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="depguard-shop-api-\d{4}-\d{2}-\d{2}\.csv"$/);
    const lines = res.text.split("\r\n");
    expect(lines[0]).toBe(`﻿${HEADER}`);
    // The results table's order: same severity, so the direct lodash before the transitive ms.
    expect(lines.slice(1, 3).map((line) => line.split(",").slice(0, 3).join(","))).toEqual(["HIGH,lodash,4.17.20", "HIGH,ms,2.0.0"]);
    expect(lines).toHaveLength(4); // the last line end leaves an empty string
  });

  it("gives the PDF as a download", async () => {
    const built = await aliceAndBob();
    const scanId = await uploadedScan(built, "COMPLETED");

    const res = await built.alice.get(`/api/scans/${scanId}/report?format=pdf`).buffer(true).parse(asBuffer).expect(200);

    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="depguard-shop-api-\d{4}-\d{2}-\d{2}\.pdf"$/);
    expect((res.body as Buffer).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("limits each user to a few reports a minute, so big PDFs can't tie up the server (429)", async () => {
    const built = await aliceAndBob({ reportLimit: 2 });
    const scanId = await uploadedScan(built, "COMPLETED");

    await built.alice.get(`/api/scans/${scanId}/report?format=csv`).expect(200);
    await built.alice.get(`/api/scans/${scanId}/report?format=csv`).expect(200);
    const res = await built.alice.get(`/api/scans/${scanId}/report?format=pdf`);
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "Too many reports in a short time. Wait a minute and try again." });

    // Per user, not per server: Bob's own scan still downloads.
    const bobProject = await createProject(built.bob);
    const bobScan = (await built.bob.post(`/api/projects/${bobProject.id}/scans`).attach("lockfile", NPM_BASIC, "package-lock.json").expect(202)).body.scan.id as string;
    built.projects.finishScan(bobScan, { status: "COMPLETED", findings: [] });
    await built.bob.get(`/api/scans/${bobScan}/report?format=csv`).expect(200);
  });

  it("names the file from the project with only safe characters", async () => {
    const built = await aliceAndBob();
    const scanId = await uploadedScan(built, "COMPLETED", 'Café "API"');

    const res = await built.alice.get(`/api/scans/${scanId}/report?format=csv`).expect(200);

    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="depguard-caf-api-\d{4}-\d{2}-\d{2}\.csv"$/);
  });
});
