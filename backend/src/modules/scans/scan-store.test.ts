import { describe, expect, it } from "vitest";
import { compareDependencies, compareFindings, webLinksOnly, type DependencyRow, type FindingRow } from "./scan-store.js";

const row = (name: string, isDirect: boolean, path: string): DependencyRow => ({
  id: path,
  name,
  version: "1.0.0",
  isDirect,
  isDev: false,
  path,
});

describe("compareDependencies", () => {
  it("sorts by name in code-point order, the same on every machine and database", () => {
    // Old npm names may contain capitals (JSONStream). A locale sort would put them among the j's,
    // and glibc's en_US collation would also move "@types/ms" among the t's.
    const names = ["zod", "JSONStream", "@types/ms", "ansi"].map((name) => row(name, true, `node_modules/${name}`));

    expect(names.sort(compareDependencies).map((d) => d.name)).toEqual(["@types/ms", "JSONStream", "ansi", "zod"]);
  });

  it("puts the direct copy of a package before nested copies, then orders by path", () => {
    const rows = [
      row("ms", false, "node_modules/z/node_modules/ms"),
      row("ms", false, "node_modules/a/node_modules/ms"),
      row("ms", true, "node_modules/ms"),
    ];

    expect(rows.sort(compareDependencies).map((d) => d.path)).toEqual([
      "node_modules/ms",
      "node_modules/a/node_modules/ms",
      "node_modules/z/node_modules/ms",
    ]);
  });
});

describe("the order of findings (tracker 12.1, wireframe 6)", () => {
  const finding = (severity: FindingRow["severity"], packageName: string, isDirect: boolean, osvId = "GHSA-1", version = "1.0.0"): FindingRow => ({
    id: `${severity}-${packageName}-${isDirect ? "direct" : "nested"}-${osvId}-${version}`,
    severity,
    packageName,
    version,
    isDirect,
    isDev: false,
    path: null,
    osvId,
    summary: null,
    affectedRange: null,
    fixedVersion: null,
  });

  it("puts the most severe first, then direct before transitive, then package name, version and advisory", () => {
    const rows = [
      finding("UNKNOWN", "a", true),
      finding("LOW", "a", true),
      finding("HIGH", "zod", false),
      finding("HIGH", "qs", false),
      finding("HIGH", "zod", true),
      finding("CRITICAL", "z", false),
      finding("MEDIUM", "a", true),
      finding("HIGH", "qs", false, "GHSA-0"),
      finding("HIGH", "qs", false, "GHSA-0", "0.9.0"),
    ];

    expect([...rows].sort(compareFindings).map((r) => r.id)).toEqual([
      "CRITICAL-z-nested-GHSA-1-1.0.0",
      "HIGH-zod-direct-GHSA-1-1.0.0",
      "HIGH-qs-nested-GHSA-0-0.9.0",
      "HIGH-qs-nested-GHSA-0-1.0.0",
      "HIGH-qs-nested-GHSA-1-1.0.0",
      "HIGH-zod-nested-GHSA-1-1.0.0",
      "MEDIUM-a-direct-GHSA-1-1.0.0",
      "LOW-a-direct-GHSA-1-1.0.0",
      "UNKNOWN-a-direct-GHSA-1-1.0.0",
    ]);
  });
});

describe("links from an advisory (tracker 12.2)", () => {
  it("keeps only web links, so a crafted javascript: or data: link never reaches the page", () => {
    const refs = [
      { type: "ADVISORY", url: "https://github.com/advisories/GHSA-1" },
      { type: "WEB", url: "HTTP://example.test/old" },
      { type: "WEB", url: "javascript:alert(1)" },
      { type: "WEB", url: " javascript:alert(1)" },
      { type: "WEB", url: "data:text/html,<script>alert(1)</script>" },
      { type: "WEB", url: "/relative/path" },
    ];
    expect(webLinksOnly(refs).map((r) => r.url)).toEqual(["https://github.com/advisories/GHSA-1", "HTTP://example.test/old"]);
  });
});
