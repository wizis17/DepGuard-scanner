import { describe, expect, it } from "vitest";
import { displayFileName } from "./receive-upload.js";

describe("displayFileName", () => {
  it("keeps an ordinary name", () => {
    expect(displayFileName("package-lock.json")).toBe("package-lock.json");
  });

  it("removes control characters such as line breaks and trims spaces", () => {
    expect(displayFileName(" shop\r\nlock\u0000.json\t")).toBe("shoplock.json");
  });

  it("keeps the last 255 characters, so the extension survives", () => {
    const name = `${"a".repeat(300)}.json`;
    expect(displayFileName(name)).toHaveLength(255);
    expect(displayFileName(name).endsWith(".json")).toBe(true);
  });

  it("falls back to package-lock.json when nothing is left", () => {
    expect(displayFileName("\u0001\u0002")).toBe("package-lock.json");
  });
});
