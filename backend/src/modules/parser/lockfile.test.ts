import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LockfileParseError, parseLockfile } from "./lockfile.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../../../../test-fixtures/${name}/package-lock.json`, import.meta.url), "utf8");

/** Builds lockfile v3 text from a hand-written "packages" map. */
const lock = (packages: Record<string, unknown>, lockfileVersion: unknown = 3) =>
  JSON.stringify({ name: "app", version: "1.0.0", lockfileVersion, requires: true, packages });

describe("parseLockfile — package names", () => {
  it("reports the real package name for an npm alias, so advisories for it are not missed", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { dependencies: { "my-lodash": "npm:lodash@4.17.20" } },
        "node_modules/my-lodash": { name: "lodash", version: "4.17.20" },
      }),
    );

    expect(deps).toEqual([
      { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/my-lodash" },
    ]);
  });
});

describe("parseLockfile — entries that are not installed third-party packages", () => {
  it("skips workspace links and workspace source folders", () => {
    const { dependencies: deps, skipped } = parseLockfile(
      lock({
        "": { name: "monorepo", workspaces: ["packages/*"] },
        "node_modules/ws-a": { resolved: "packages/ws-a", link: true },
        "node_modules/lodash": { version: "4.17.21" },
        "packages/ws-a": { name: "ws-a", version: "0.1.0", dependencies: { lodash: "4.17.21" } },
      }),
    );

    expect(deps.map((d) => d.path)).toEqual(["node_modules/lodash"]);
    expect(skipped).toEqual([]); // a link is our own code, not an unchecked package
  });

  it("reports an installed package without a version as skipped instead of dropping it silently", () => {
    const { dependencies, skipped } = parseLockfile(
      lock({
        "": { dependencies: { broken: "*", ok: "1.0.0" } },
        "node_modules/broken": { resolved: "https://registry.npmjs.org/broken/-/broken.tgz" },
        "node_modules/ok": { version: "1.0.0" },
      }),
    );

    expect(dependencies.map((d) => d.name)).toEqual(["ok"]);
    expect(skipped).toEqual([{ path: "node_modules/broken", reason: "missing version" }]);
  });
});

describe("parseLockfile — direct vs transitive", () => {
  it("marks a nested copy of a direct dependency's name as transitive", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { name: "app", version: "1.0.0", dependencies: { lodash: "^4.17.21", a: "1.0.0" } },
        "node_modules/a": { version: "1.0.0", dependencies: { lodash: "3.10.1" } },
        "node_modules/a/node_modules/lodash": { version: "3.10.1" },
        "node_modules/lodash": { version: "4.17.21" },
      }),
    );

    expect(deps).toEqual([
      { name: "a", version: "1.0.0", isDirect: true, isDev: false, path: "node_modules/a" },
      { name: "lodash", version: "3.10.1", isDirect: false, isDev: false, path: "node_modules/a/node_modules/lodash" },
      { name: "lodash", version: "4.17.21", isDirect: true, isDev: false, path: "node_modules/lodash" },
    ]);
  });

  it("treats root optionalDependencies and peerDependencies as direct", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { optionalDependencies: { fsevents: "2.3.3" }, peerDependencies: { react: "18.3.1" } },
        "node_modules/fsevents": { version: "2.3.3", optional: true },
        "node_modules/react": { version: "18.3.1", peer: true },
      }),
    );

    expect(deps.map((d) => [d.name, d.isDirect])).toEqual([
      ["fsevents", true],
      ["react", true],
    ]);
  });
});

describe("parseLockfile — invalid input", () => {
  it.each([
    ["text that is not JSON", "{ not json", "This file isn't valid JSON."],
    ["a JSON array", "[]", "This file must contain a JSON object, like the files npm writes."],
    ["JSON null", "null", "This file must contain a JSON object, like the files npm writes."],
    ["a package.json (no lockfileVersion)", JSON.stringify({ name: "app", dependencies: {} }), "This is a package.json, not a package-lock.json."],
    ["another JSON file", JSON.stringify({ compilerOptions: {} }), "This isn't a package-lock.json (no lockfileVersion field)."],
    ["a lockfile whose packages is not an object", lock(["node_modules/x"] as unknown as Record<string, unknown>), 'no "packages" section'],
    ["lockfile v1 (no packages section)", JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: "1.0.0" } } }), "Lockfile version 1 isn't supported yet."],
  ])("rejects %s with a LockfileParseError", (_label, text, message) => {
    expect(() => parseLockfile(text)).toThrow(LockfileParseError);
    expect(() => parseLockfile(text)).toThrow(message);
  });

  it("skips an entry that is not an object instead of crashing", () => {
    const { dependencies, skipped } = parseLockfile(
      lock({
        "node_modules/bad": null,
        "node_modules/ok": { version: "1.0.0" },
      }),
    );

    expect(dependencies.map((d) => d.name)).toEqual(["ok"]);
    expect(skipped).toEqual([{ path: "node_modules/bad", reason: "malformed entry" }]);
  });
});

describe("parseLockfile — direct dependencies of workspaces and linked folders (tracker 7.2)", () => {
  it("marks a workspace's dependency as direct, also when npm hoists it to the root", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { workspaces: ["packages/*"] },
        "node_modules/api": { resolved: "packages/api", link: true },
        "node_modules/lodash": { version: "4.17.20" },
        "packages/api": { name: "api", version: "1.0.0", dependencies: { lodash: "4.17.20" } },
      }),
    );

    expect(deps.map((d) => [d.path, d.isDirect])).toEqual([["node_modules/lodash", true]]);
  });

  it("follows Node's lookup: the workspace's own copy is direct, a hoisted copy of the same name is not", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { workspaces: ["packages/*"], dependencies: { debug: "2.6.9" } },
        "node_modules/debug": { version: "2.6.9", dependencies: { ms: "2.0.0" } },
        "node_modules/ms": { version: "2.0.0" },
        "packages/web": { name: "web", version: "1.0.0", dependencies: { ms: "2.1.3" } },
        "packages/web/node_modules/ms": { version: "2.1.3" },
      }),
    );

    expect(deps.map((d) => [d.path, d.isDirect])).toEqual([
      ["node_modules/debug", true],
      ["node_modules/ms", false],
      ["packages/web/node_modules/ms", true],
    ]);
  });

  it("counts a workspace's devDependencies, optionalDependencies and peerDependencies as direct", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { workspaces: ["packages/*"] },
        "node_modules/vitest": { version: "4.0.0", dev: true },
        "node_modules/fsevents": { version: "2.3.3", optional: true },
        "node_modules/react": { version: "19.0.0", peer: true },
        "packages/ui": {
          version: "1.0.0",
          devDependencies: { vitest: "^4.0.0" },
          optionalDependencies: { fsevents: "2.3.3" },
          peerDependencies: { react: "^19.0.0" },
        },
      }),
    );

    expect(deps.map((d) => [d.name, d.isDirect])).toEqual([
      ["vitest", true],
      ["fsevents", true],
      ["react", true],
    ]);
  });

  it("does not look in the project's node_modules for a folder outside the project (file: link)", () => {
    // Node resolves from ../shared upwards (../shared/node_modules, ../node_modules), never into ./node_modules.
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { dependencies: { shared: "file:../shared" } },
        "node_modules/shared": { resolved: "../shared", link: true },
        "node_modules/chalk": { version: "5.0.0" },
        "../shared": { version: "1.0.0", dependencies: { chalk: "^5.0.0", semver: "^7.0.0" } },
        "../shared/node_modules/semver": { version: "7.6.0" },
      }),
    );

    expect(deps.map((d) => [d.path, d.isDirect])).toEqual([
      ["node_modules/chalk", false],
      ["../shared/node_modules/semver", true],
    ]);
  });
});

describe("parseLockfile — real fixture", () => {
  it("lists every installed package with its exact version, direct/transitive and dev flags", () => {
    const { dependencies: deps } = parseLockfile(fixture("npm-basic"));

    // Hand-checked against test-fixtures/npm-basic/package-lock.json
    expect(deps).toEqual([
      { name: "@types/ms", version: "0.7.34", isDirect: true, isDev: true, path: "node_modules/@types/ms" },
      { name: "debug", version: "2.6.9", isDirect: true, isDev: false, path: "node_modules/debug" },
      { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash" },
      { name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/ms" },
    ]);
  });

  it("marks each workspace's own dependencies as direct in a real npm monorepo lockfile", () => {
    const parsed = parseLockfile(fixture("npm-workspaces"));

    // Hand-checked against test-fixtures/npm-workspaces (see its README entry)
    expect(parsed).toEqual({
      dependencies: [
        { name: "debug", version: "2.6.9", isDirect: true, isDev: false, path: "node_modules/debug" },
        { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash" },
        { name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/ms" },
        { name: "ms", version: "2.1.3", isDirect: true, isDev: false, path: "packages/web/node_modules/ms" },
      ],
      skipped: [],
    });
  });
});
