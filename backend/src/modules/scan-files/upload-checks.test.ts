import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkScanFile, type Slot } from "./check-file.js";

interface Case {
  name: string;
  slot: Slot;
  fileName: string;
  text: string;
  message: string | null;
  lockfileVersion?: number;
}

// Shared with the frontend, so the browser's pre-check and the server always agree.
const { cases } = JSON.parse(
  readFileSync(new URL("../../../../test-fixtures/upload-checks.json", import.meta.url), "utf8"),
) as { cases: Case[] };

describe("checkScanFile (test-fixtures/upload-checks.json)", () => {
  it("has cases for both files", () => {
    expect(cases.filter((c) => c.slot === "lockfile").length).toBeGreaterThan(10);
    expect(cases.filter((c) => c.slot === "manifest").length).toBeGreaterThan(3);
  });

  it.each(cases.map((c) => [`${c.slot}: ${c.name}`, c] as const))("%s", (_label, c) => {
    const result = checkScanFile(c.slot, { originalname: c.fileName, buffer: Buffer.from(c.text, "utf8") });
    if (c.message === null) {
      // The parsed object comes back too, so the upload route doesn't parse the file twice.
      const json = JSON.parse(c.text.replace(/^﻿/, ""));
      expect(result).toEqual({ ok: true, lockfileVersion: c.lockfileVersion ?? null, json });
    } else {
      expect(result).toEqual({ ok: false, message: c.message });
    }
  });

  it("rejects bytes that are not UTF-8 text, with the suffix for package.json", () => {
    // {"a":"\xff"}: valid JSON if 0xff were replaced with U+FFFD, so only the UTF-8 check rejects it.
    const buffer = Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]);
    expect(checkScanFile("lockfile", { originalname: "package-lock.json", buffer })).toEqual({
      ok: false,
      message: "This file isn't a text file.",
    });
    expect(checkScanFile("manifest", { originalname: "package.json", buffer })).toEqual({
      ok: false,
      message: "This file isn't a text file. Fix it, or remove it to scan the lockfile alone.",
    });
  });

  it("accepts the real npm-basic fixture lockfile and package.json", () => {
    const read = (name: string) => readFileSync(new URL(`../../../../test-fixtures/npm-basic/${name}`, import.meta.url));
    expect(checkScanFile("lockfile", { originalname: "package-lock.json", buffer: read("package-lock.json") })).toEqual({
      ok: true,
      lockfileVersion: 3,
      json: JSON.parse(read("package-lock.json").toString("utf8")),
    });
    expect(checkScanFile("manifest", { originalname: "package.json", buffer: read("package.json") })).toEqual({
      ok: true,
      lockfileVersion: null,
      json: JSON.parse(read("package.json").toString("utf8")),
    });
  });
});
