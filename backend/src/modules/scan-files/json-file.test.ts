import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, readJsonFile } from "./json-file.js";

const file = (originalname: string, text: string | Buffer) => ({
  originalname,
  buffer: typeof text === "string" ? Buffer.from(text, "utf8") : text,
});

describe("readJsonFile", () => {
  it("returns the parsed object of a .json file", () => {
    expect(readJsonFile(file("package-lock.json", '{"lockfileVersion":3}'))).toEqual({
      ok: true,
      json: { lockfileVersion: 3 },
    });
  });

  it("accepts an upper-case .JSON extension", () => {
    expect(readJsonFile(file("PACKAGE-LOCK.JSON", "{}")).ok).toBe(true);
  });

  it.each(["package-lock.txt", "package-lock", "package-lock.json.exe", "json", ".json.zip"])(
    "rejects %s because only .json files are accepted",
    (name) => {
      expect(readJsonFile(file(name, "{}"))).toEqual({ ok: false, message: "Only .json files can be uploaded." });
    },
  );

  it("ignores a UTF-8 byte order mark, which Windows editors add", () => {
    expect(readJsonFile(file("package.json", '﻿{"name":"shop"}'))).toEqual({ ok: true, json: { name: "shop" } });
  });

  it.each([
    ["an empty file", ""],
    ["whitespace only", "  \n "],
  ])("rejects %s", (_label, text) => {
    expect(readJsonFile(file("package.json", text))).toEqual({ ok: false, message: "This file is empty." });
  });

  it.each([
    ["broken JSON", '{"name": "shop",}'],
    ["JavaScript, not JSON", "module.exports = {}"],
    ["two documents", "{}{}"],
  ])("rejects %s", (_label, text) => {
    expect(readJsonFile(file("package.json", text))).toEqual({ ok: false, message: "This file isn't valid JSON." });
  });

  it("rejects bytes that are not UTF-8 text (e.g. a renamed binary)", () => {
    // {"a":"\xff"}: valid JSON if 0xff were replaced with U+FFFD, so only the UTF-8 check rejects it.
    const binary = Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]);
    expect(readJsonFile(file("package.json", binary))).toEqual({ ok: false, message: "This file isn't valid JSON." });
  });

  it.each([
    ["an array", "[1, 2]"],
    ["a string", '"package"'],
    ["a number", "3"],
    ["null", "null"],
  ])("rejects JSON that is %s, because npm files are objects", (_label, text) => {
    expect(readJsonFile(file("package.json", text))).toEqual({
      ok: false,
      message: "This file must contain a JSON object, like the files npm writes.",
    });
  });

  it("keeps a __proto__ key as plain data, without changing any prototype", () => {
    const result = readJsonFile(file("package.json", '{"__proto__": {"polluted": true}}'));
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("allows 5 MB per file", () => {
    expect(MAX_UPLOAD_BYTES).toBe(5 * 1024 * 1024);
  });
});
