/** One installed package of a scan, with what loads it (parser `requiredBy`, D40). */
export interface GraphPackage {
  /** Lockfile key, e.g. "node_modules/express/node_modules/qs". */
  key: string;
  name: string;
  version: string;
  requiredBy: string[];
}

/** One step of "how it gets into your project": the project, one of its folders, or a package. */
export type PathStep =
  | { kind: "project" }
  /** A workspace or linked folder of the project, e.g. "packages/web". */
  | { kind: "folder"; folder: string }
  /** version null: a requirer DepGuard didn't check (e.g. installed from git), named from its folder. */
  | { kind: "package"; name: string; version: string | null };

export interface DependencyPaths {
  /** Each from the project (or a folder) to the package, shortest first. Empty if none were recorded. */
  paths: PathStep[][];
  /** There are more paths than the ones listed. */
  more: boolean;
}

const NODE_MODULES = "node_modules/";
const isOwnFolder = (key: string) => !key.includes(NODE_MODULES);

/** Steps tried while walking up; real lockfiles need a few hundred. Guards against crafted graphs. */
const MAX_STEPS = 10_000;

function stepFor(key: string, graph: Map<string, GraphPackage>): PathStep {
  const pkg = graph.get(key);
  if (pkg) return { kind: "package", name: pkg.name, version: pkg.version };
  if (key === "") return { kind: "project" };
  if (isOwnFolder(key)) return { kind: "folder", folder: key };
  return { kind: "package", name: key.slice(key.lastIndexOf(NODE_MODULES) + NODE_MODULES.length), version: null };
}

/**
 * Tracker 12.2, D40. The ways the package at `targetKey` gets into the project, at most `limit`,
 * shortest first. First every package's distance from the project is worked out (one pass down
 * the graph); then the walk goes up from the package, always to the nearest requirer first, so
 * the first path found is a shortest one and each further path costs only its own length, even
 * when a graph has millions of paths.
 */
export function pathsTo(targetKey: string, graph: Map<string, GraphPackage>, limit = 5): DependencyPaths {
  if (!graph.has(targetKey)) return { paths: [], more: false };

  // Where paths start: the project's own folders, and requirers that aren't checked packages.
  const children = new Map<string, string[]>();
  for (const pkg of graph.values()) {
    for (const parent of pkg.requiredBy) {
      const list = children.get(parent);
      if (list) list.push(pkg.key);
      else children.set(parent, [pkg.key]);
    }
  }
  const distance = new Map<string, number>();
  const queue = [...children.keys()].filter((key) => !graph.has(key));
  for (const start of queue) distance.set(start, 0);
  for (let i = 0; i < queue.length; i++) {
    const key = queue[i]!;
    for (const child of children.get(key) ?? []) {
      if (distance.has(child)) continue;
      distance.set(child, distance.get(key)! + 1);
      queue.push(child);
    }
  }
  if (!distance.has(targetKey)) return { paths: [], more: false };

  const nearestFirst = (a: string, b: string) =>
    distance.get(a)! - distance.get(b)! || Number(isOwnFolder(b)) - Number(isOwnFolder(a)) || (a < b ? -1 : a > b ? 1 : 0);

  const found: string[][] = [];
  const chain = [targetKey];
  const onChain = new Set(chain);
  let steps = 0;
  let cutShort = false;

  /** true once enough paths are found (or the step budget is spent). */
  function walk(key: string): boolean {
    if (++steps > MAX_STEPS) {
      cutShort = true;
      return true;
    }
    const pkg = graph.get(key);
    if (!pkg) {
      found.push([...chain].reverse());
      return found.length > limit;
    }
    const parents = pkg.requiredBy.filter((p) => distance.has(p) && !onChain.has(p)).sort(nearestFirst);
    for (const parent of parents) {
      chain.push(parent);
      onChain.add(parent);
      const stop = walk(parent);
      chain.pop();
      onChain.delete(parent);
      if (stop) return true;
    }
    return false;
  }
  walk(targetKey);

  const shortestFirst = found.sort((a, b) => a.length - b.length);
  return {
    paths: shortestFirst.slice(0, limit).map((keys) => keys.map((key) => stepFor(key, graph))),
    more: found.length > limit || cutShort,
  };
}
