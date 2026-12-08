import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, readJsonFile } from "./json-file.js";

// The exact messages for each kind of bad file are in test-fixtures/upload-checks.json
// (upload-checks.test.ts). These tests cover what that file can't express.

const file = (originalname: string, text: string) => ({ originalname, buffer: Buffer.from(text, "utf8") });

describe("readJsonFile", () => {
  it("returns the parsed object of a .json file", () => {
    expect(readJsonFile(file("package-lock.json", '{"lockfileVersion":3}'))).toEqual({
      ok: true,
      json: { lockfileVersion: 3 },
    });
  });

  it("tells a wrong file type apart from unusable content", () => {
    expect(readJsonFile(file("package-lock.txt", "{}"))).toMatchObject({ ok: false, kind: "extension" });
    expect(readJsonFile(file("package-lock.json", "{"))).toMatchObject({ ok: false, kind: "content" });
    expect(readJsonFile(file("package-lock.json", "[]"))).toMatchObject({ ok: false, kind: "content" });
  });

  it.each(["package-lock", "package-lock.json.exe", "json", ".json.zip"])("rejects the name %s", (name) => {
    expect(readJsonFile(file(name, "{}"))).toMatchObject({ ok: false, message: "Only .json files can be uploaded." });
  });

  it("keeps a __proto__ key as plain data, without changing any prototype", () => {
    const result = readJsonFile(file("package.json", '{"__proto__": {"polluted": true}}'));
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("gives the line of a JSON error deep in a large file", () => {
    const lines = Array.from({ length: 5000 }, (_, k) => `  "pkg-${k}": "1.0.${k}",`);
    lines[4321] = '  "pkg-4321": 1.0.4321,'; // a version without quotes
    const text = `{\n${lines.join("\n")}\n  "last": true\n}`;
    expect(readJsonFile(file("package-lock.json", text))).toMatchObject({
      message: 'This file isn\'t valid JSON (line 4323: unexpected ".").',
    });
  });

  it("allows 5 MB per file", () => {
    expect(MAX_UPLOAD_BYTES).toBe(5 * 1024 * 1024);
  });
});
