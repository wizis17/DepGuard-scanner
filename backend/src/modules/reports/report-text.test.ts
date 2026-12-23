import { describe, expect, it } from "vitest";
import { fixText, reportFilename } from "./report-text.js";

describe("suggested fix as one line of report text (tracker 13.2, D46)", () => {
  it("is the command for an upgrade", () => {
    expect(fixText({ kind: "upgrade", packageName: "lodash", fixedVersion: "4.17.21", command: "npm install lodash@4.17.21" })).toBe("npm install lodash@4.17.21");
  });

  it("names the fixed version when an upgrade has no safe command", () => {
    expect(fixText({ kind: "upgrade", packageName: "x; rm", fixedVersion: "1.0.1", command: null })).toBe("Upgrade x; rm to 1.0.1 or later");
  });

  it("says where the override goes, then npm install", () => {
    expect(
      fixText({ kind: "override", packageName: "qs", fixedVersion: "6.7.3", parent: "express", override: '"overrides": { "express": { "qs": "6.7.3" } }', command: "npm install" }),
    ).toBe('"overrides": { "express": { "qs": "6.7.3" } } in the root package.json, then npm install');
  });

  it("names the fixed version when an override has no safe text", () => {
    expect(fixText({ kind: "override", packageName: "$(id)", fixedVersion: "1.0.1", parent: "express", override: null, command: null })).toBe(
      "Upgrade $(id) to 1.0.1 or later",
    );
  });

  it("is empty when the advisory gives no fix", () => {
    expect(fixText({ kind: "none" })).toBe("");
  });
});

describe("report file name (tracker 13.2)", () => {
  const at = new Date("2026-12-01T23:30:00Z");

  it("is depguard, the project and the scan's UTC date", () => {
    expect(reportFilename("shop-api", at, "csv")).toBe("depguard-shop-api-2026-12-01.csv");
    expect(reportFilename("shop-api", at, "pdf")).toBe("depguard-shop-api-2026-12-01.pdf");
  });

  it("keeps only a-z, 0-9 and dashes from the project name", () => {
    expect(reportFilename('My "Shop" API\r\n/v2', at, "csv")).toBe("depguard-my-shop-api-v2-2026-12-01.csv");
    expect(reportFilename("Café ☕", at, "csv")).toBe("depguard-caf-2026-12-01.csv");
  });

  it("says report when nothing of the name is left", () => {
    expect(reportFilename("☕☕", at, "pdf")).toBe("depguard-report-2026-12-01.pdf");
    expect(reportFilename("---", at, "pdf")).toBe("depguard-report-2026-12-01.pdf");
  });

  it("keeps at most 50 characters of the name, without a dash at the end", () => {
    expect(reportFilename("a".repeat(80), at, "csv")).toBe(`depguard-${"a".repeat(50)}-2026-12-01.csv`);
    expect(reportFilename(`${"a".repeat(49)} b`, at, "csv")).toBe(`depguard-${"a".repeat(49)}-2026-12-01.csv`);
  });
});
