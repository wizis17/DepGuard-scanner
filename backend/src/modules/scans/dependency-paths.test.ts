import { describe, expect, it } from "vitest";
import { pathsTo, type GraphPackage } from "./dependency-paths.js";

/** "express@4.17.1 <- ''" style: a package at node_modules/<name>, required by the given keys. */
const pkg = (spec: string, ...requiredBy: string[]): GraphPackage => {
  const [name, version] = spec.split("@") as [string, string];
  return { key: `node_modules/${name}`, name, version, requiredBy };
};
const graph = (...packages: GraphPackage[]) => new Map(packages.map((p) => [p.key, p]));
/** A path as text: "project > express@4.17.1 > qs@6.7.0". */
const text = (path: ReturnType<typeof pathsTo>["paths"][number]) =>
  path.map((step) => (step.kind === "project" ? "project" : step.kind === "folder" ? `[${step.folder}]` : `${step.name}@${step.version ?? "?"}`)).join(" > ");

describe("how a package gets into the project (tracker 12.2, D40)", () => {
  it("is one step for a direct dependency", () => {
    const g = graph(pkg("lodash@4.17.20", ""));
    expect(pathsTo("node_modules/lodash", g).paths.map(text)).toEqual(["project > lodash@4.17.20"]);
  });

  it("lists every way in, shortest first (wireframe 7: qs through express, and through body-parser)", () => {
    const g = graph(
      pkg("express@4.17.1", ""),
      pkg("body-parser@1.19.0", "node_modules/express"),
      pkg("qs@6.7.0", "node_modules/body-parser", "node_modules/express"),
    );

    expect(pathsTo("node_modules/qs", g)).toEqual({
      paths: [
        [{ kind: "project" }, { kind: "package", name: "express", version: "4.17.1" }, { kind: "package", name: "qs", version: "6.7.0" }],
        [
          { kind: "project" },
          { kind: "package", name: "express", version: "4.17.1" },
          { kind: "package", name: "body-parser", version: "1.19.0" },
          { kind: "package", name: "qs", version: "6.7.0" },
        ],
      ],
      more: false,
    });
  });

  it("starts at the workspace folder for a workspace's dependency", () => {
    const g = graph(pkg("ms@2.1.3", "packages/web", ""));
    expect(pathsTo("node_modules/ms", g).paths.map(text)).toEqual(["project > ms@2.1.3", "[packages/web] > ms@2.1.3"]);
  });

  it("doesn't go round in circles when packages require each other", () => {
    const g = graph(pkg("a@1.0.0", "", "node_modules/b"), pkg("b@1.0.0", "node_modules/a"));
    expect(pathsTo("node_modules/b", g).paths.map(text)).toEqual(["project > a@1.0.0 > b@1.0.0"]);
  });

  it("starts at a requirer that isn't a checked package (e.g. from git), named from its folder", () => {
    const g = graph(pkg("ms@2.0.0", "node_modules/@me/fork/node_modules/x"));
    expect(pathsTo("node_modules/ms", g).paths.map(text)).toEqual(["x@? > ms@2.0.0"]);
  });

  it("starts at the project's own folder before a requirer DepGuard didn't check, at the same distance", () => {
    // "node_modules/x" sorts before "packages/web" as text; the workspace still comes first.
    const g = graph(pkg("ms@2.0.0", "node_modules/x", "packages/web"));
    expect(pathsTo("node_modules/ms", g).paths.map(text)).toEqual(["[packages/web] > ms@2.0.0", "x@? > ms@2.0.0"]);
  });

  it("lists the paths shortest first, also when the walk finds a longer one before a shorter one", () => {
    const g = graph(
      pkg("a@1.0.0", "", "node_modules/c"),
      pkg("c@1.0.0", "node_modules/d"),
      pkg("d@1.0.0", ""),
      pkg("b@1.0.0", "node_modules/e"),
      pkg("e@1.0.0", ""),
      pkg("target@1.0.0", "node_modules/a", "node_modules/b"),
    );
    expect(pathsTo("node_modules/target", g).paths.map(text)).toEqual([
      "project > a@1.0.0 > target@1.0.0",
      "project > e@1.0.0 > b@1.0.0 > target@1.0.0",
      "project > d@1.0.0 > c@1.0.0 > a@1.0.0 > target@1.0.0",
    ]);
  });

  it("gives no paths when none were recorded (scans from before 12.2)", () => {
    expect(pathsTo("node_modules/ms", graph(pkg("ms@2.0.0")))).toEqual({ paths: [], more: false });
    expect(pathsTo("node_modules/unknown", graph())).toEqual({ paths: [], more: false });
  });

  it("stops at the limit and says there are more", () => {
    const g = graph(
      pkg("a@1.0.0", ""),
      pkg("b@1.0.0", ""),
      pkg("c@1.0.0", ""),
      pkg("target@1.0.0", "", "node_modules/a", "node_modules/b", "node_modules/c"),
    );
    const result = pathsTo("node_modules/target", g, 3);
    expect(result.paths.map(text)).toEqual(["project > target@1.0.0", "project > a@1.0.0 > target@1.0.0", "project > b@1.0.0 > target@1.0.0"]);
    expect(result.more).toBe(true);
  });

  it("stays quick on a graph with millions of paths (layers that each double them)", () => {
    // 22 layers of two packages, each required by both of the layer above: 2^22 paths.
    const packages: GraphPackage[] = [];
    let above = [""];
    for (let layer = 0; layer < 22; layer++) {
      const here = [`node_modules/l${layer}a`, `node_modules/l${layer}b`];
      for (const key of here) packages.push({ key, name: key.slice(13), version: "1.0.0", requiredBy: above });
      above = here;
    }
    packages.push({ key: "node_modules/target", name: "target", version: "1.0.0", requiredBy: above });

    const started = performance.now();
    const result = pathsTo("node_modules/target", graph(...packages));

    expect(performance.now() - started).toBeLessThan(1000);
    expect(result.paths).toHaveLength(5);
    expect(result.more).toBe(true);
    expect(result.paths[0]).toHaveLength(24); // project + 22 layers + target: shortest possible
  });

  it("stops after a bounded walk and says there are more, even when asked for every path", () => {
    const packages: GraphPackage[] = [];
    let above = [""];
    for (let layer = 0; layer < 22; layer++) {
      const here = [`node_modules/l${layer}a`, `node_modules/l${layer}b`];
      for (const key of here) packages.push({ key, name: key.slice(13), version: "1.0.0", requiredBy: above });
      above = here;
    }
    packages.push({ key: "node_modules/target", name: "target", version: "1.0.0", requiredBy: above });

    const started = performance.now();
    const result = pathsTo("node_modules/target", graph(...packages), Number.MAX_SAFE_INTEGER);

    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.more).toBe(true);
    expect(result.paths.length).toBeGreaterThan(0);
  });
});
