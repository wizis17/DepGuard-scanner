/**
 * npm package-lock.json parser: lockfile v2/v3 ("packages" map) and v1 (npm 6 "dependencies"
 * tree, tracker 7.3).
 *
 * Input is untrusted text from an upload: it is only parsed as JSON, never executed,
 * and every field is type-checked before use.
 */

export interface LockfileDependency {
  name: string;
  version: string;
  isDirect: boolean;
  isDev: boolean;
  /** Key in the lockfile "packages" map, e.g. "node_modules/a/node_modules/b". */
  path: string;
  /**
   * Lockfile keys of everything that loads this copy (tracker 12.2, D40): "" for the project,
   * "packages/web" for a workspace, "node_modules/express" for another package. Sorted. The
   * paths "how it gets into your project" are traced through these.
   */
  requiredBy: string[];
}

/** A package the lockfile lists but that cannot be checked; the scan must report it, not hide it. */
export interface SkippedEntry {
  path: string;
  reason: string;
}

export interface ParsedLockfile {
  dependencies: LockfileDependency[];
  skipped: SkippedEntry[];
}

/** The file cannot be used at all; the message is safe to show to the user. */
export class LockfileParseError extends Error {
  override name = "LockfileParseError";
}

interface PackageEntry {
  /** Only present when it differs from the folder name, e.g. npm aliases. */
  name?: unknown;
  version?: unknown;
  /** Where npm got it: a registry tarball URL, "git+ssh://…#sha", "file:…"; absent when bundled. */
  resolved?: unknown;
  dev?: unknown;
  link?: unknown;
  dependencies?: unknown;
  devDependencies?: unknown;
  optionalDependencies?: unknown;
  peerDependencies?: unknown;
}

const NODE_MODULES = "node_modules/";

/** "git+https:", "github:", "https:", "file:" — a source instead of a version number. */
const URL_LIKE = /^[a-z][a-z0-9+.-]*:/i;

/** A "resolved" source other than an http(s) registry tarball: git, a GitHub shortcut, a local file. */
const isOffRegistry = (resolved: unknown) =>
  typeof resolved === "string" && URL_LIKE.test(resolved) && !/^https?:/i.test(resolved);

/**
 * Lockfile v1 doesn't store install paths; they are built from the nesting, and each level makes
 * every path below it longer. A small crafted file could make gigabytes of path text, so the
 * total is capped. Real lockfiles stay far below it (thousands of packages, paths under 200
 * characters).
 */
const MAX_V1_PATH_CHARACTERS = 20_000_000;

/**
 * Tracing who requires each package (D40) looks every requirement up Node's way, walking up the
 * folders. A crafted file (deep nesting, thousands of requirements per entry) can make that walk
 * huge: 1.2 MB took 5.7 s before this cap and 200 levels didn't finish in 2 minutes. Real
 * lockfiles build about 200 characters of keys per entry (DepGuard's own backend lockfile:
 * 78,031 for 392 entries), so the cap leaves room for about 100,000 packages.
 */
const MAX_LOOKUP_CHARACTERS = 20_000_000;

/**
 * npm's own limits: 214 characters for a name, 256 for a version (semver). A longer one can't be a
 * published package, and PostgreSQL can't index one of several thousand characters (tracker 14.3).
 */
const MAX_NAME_CHARACTERS = 214;
const MAX_VERSION_CHARACTERS = 256;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const keysOf = (value: unknown): string[] => (isObject(value) ? Object.keys(value) : []);

/** Keys a package.json has; used to spot one picked by mistake. */
const MANIFEST_KEYS = ["dependencies", "devDependencies", "scripts", "version", "name"];

export type LockfileShape =
  /** v2/v3: a flat "packages" map keyed by install path. v2 also has the v1 tree; it is ignored. */
  | { ok: true; lockfileVersion: number; layout: "packages"; packages: Record<string, unknown> }
  /** v1 (npm 6): a nested "dependencies" tree, and no entry for the project itself. */
  | { ok: true; lockfileVersion: number; layout: "tree"; tree: Record<string, unknown> }
  | { ok: false; message: string };

/**
 * Whether a parsed JSON object is a lockfile this parser can read. The messages are shown to
 * the user as they are, both at upload (tracker 6.3) and by the parser.
 */
export function checkLockfileShape(json: Record<string, unknown>): LockfileShape {
  if (typeof json.lockfileVersion !== "number") {
    if (!("lockfileVersion" in json) && MANIFEST_KEYS.some((key) => key in json)) {
      return fail("This is a package.json, not a package-lock.json. Choose package-lock.json here.");
    }
    return fail("This isn't a package-lock.json (no lockfileVersion field).");
  }
  if (isObject(json.packages)) {
    return { ok: true, lockfileVersion: json.lockfileVersion, layout: "packages", packages: json.packages };
  }
  if (json.lockfileVersion === 1) {
    // npm 6 leaves "dependencies" out when the project has none.
    if (json.dependencies === undefined) return { ok: true, lockfileVersion: 1, layout: "tree", tree: {} };
    if (isObject(json.dependencies)) return { ok: true, lockfileVersion: 1, layout: "tree", tree: json.dependencies };
    return fail('This isn\'t a valid package-lock.json (no "dependencies" section).');
  }
  return fail('This isn\'t a valid package-lock.json (no "packages" section).');
}

const fail = (message: string): LockfileShape => ({ ok: false, message });

/**
 * `manifest` is the project's package.json. Lockfile v1 needs it: the tree has no entry for the
 * project, so only package.json says which packages are direct. Later versions ignore it.
 */
export function parseLockfile(text: string, manifest?: Record<string, unknown>): ParsedLockfile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LockfileParseError("This file isn't valid JSON.");
  }

  if (!isObject(json)) throw new LockfileParseError("This file must contain a JSON object, like the files npm writes.");
  return readLockfile(json, manifest);
}

/** Same as parseLockfile, for a file that has already been parsed as JSON (the upload route). */
export function readLockfile(json: Record<string, unknown>, manifest?: Record<string, unknown>): ParsedLockfile {
  const shape = checkLockfileShape(json);
  if (!shape.ok) throw new LockfileParseError(shape.message);
  if (shape.layout === "tree" && !manifest) {
    throw new LockfileParseError("Lockfile version 1 needs package.json to tell direct dependencies from the rest. Upload both files.");
  }
  const packages = shape.layout === "packages" ? shape.packages : treeToPackages(shape.tree, manifest!);

  const directPaths = findDirectPaths(packages);
  const requirers = findRequirers(packages);

  const dependencies: LockfileDependency[] = [];
  const skipped: SkippedEntry[] = [];
  for (const [path, value] of Object.entries(packages)) {
    // Root project and workspace source folders are the user's own code.
    if (!path.includes(NODE_MODULES)) continue;
    // "node_modules/" with no package name after it (tracker 8.1).
    if (!isObject(value) || path.endsWith(NODE_MODULES)) {
      skipped.push({ path, reason: "malformed entry" });
      continue;
    }
    const entry: PackageEntry = value;
    // Symlinks to workspace packages, also the user's own code.
    if (entry.link === true) continue;
    if (typeof entry.version !== "string" || entry.version === "") {
      skipped.push({ path, reason: "missing version" });
      continue;
    }
    // Lockfile v1 writes git and tarball sources as the version ("git+https://…#sha"); v2/v3 put
    // them in "resolved" and copy the version from the package's own package.json. Either way the
    // code may differ from the npm release with that number, so the package is reported as
    // unchecked (tracker 8.1). Registry tarballs (https:, public or private) are checked.
    if (URL_LIKE.test(entry.version) || isOffRegistry(entry.resolved)) {
      skipped.push({ path, reason: "not from the npm registry" });
      continue;
    }
    // Folder name; for an alias ("my-lodash": "npm:lodash@…") this is the alias.
    const installName = path.slice(path.lastIndexOf(NODE_MODULES) + NODE_MODULES.length);
    const name = typeof entry.name === "string" ? entry.name : installName;
    if (name.length > MAX_NAME_CHARACTERS || entry.version.length > MAX_VERSION_CHARACTERS) {
      skipped.push({ path, reason: "malformed entry" });
      continue;
    }
    dependencies.push({
      name,
      version: entry.version,
      isDirect: directPaths.has(path),
      isDev: entry.dev === true,
      path,
      requiredBy: [...(requirers.get(path) ?? [])].sort(),
    });
  }
  return { dependencies, skipped };
}

/**
 * Tracker 7.3. Turns the v1 tree into the v2/v3 "packages" map, so one loop reads every version.
 * package.json becomes the root entry (""), which v1 lacks. Install paths come out the same as
 * npm 7+ writes them ("node_modules/a/node_modules/b"). Walks with its own stack, in the file's
 * order (parent, its children, then the next sibling), so deep nesting can't overflow the stack.
 */
function treeToPackages(tree: Record<string, unknown>, manifest: Record<string, unknown>): Record<string, unknown> {
  const packages: Record<string, unknown> = {
    "": {
      dependencies: manifest.dependencies,
      devDependencies: manifest.devDependencies,
      optionalDependencies: manifest.optionalDependencies,
      peerDependencies: manifest.peerDependencies,
    },
  };
  let pathCharacters = 0;
  const stack = [{ prefix: "", entries: Object.entries(tree), next: 0 }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    const item = frame.entries[frame.next++];
    if (!item) {
      stack.pop();
      continue;
    }
    const [name, value] = item;
    const path = frame.prefix + NODE_MODULES + name;
    pathCharacters += path.length;
    if (pathCharacters > MAX_V1_PATH_CHARACTERS) {
      throw new LockfileParseError("This lockfile is nested too deeply to read.");
    }
    packages[path] = isObject(value) ? fromV1Entry(value) : value;
    if (isObject(value) && isObject(value.dependencies)) {
      stack.push({ prefix: `${path}/`, entries: Object.entries(value.dependencies), next: 0 });
    }
  }
  return packages;
}

/** One v1 entry as a v2/v3 one: an alias ("npm:lodash@4.17.15") gets its real name and version. */
function fromV1Entry(entry: Record<string, unknown>): PackageEntry {
  const { version } = entry;
  const dev = entry.dev === true;
  if (typeof version !== "string") return { dev };
  // A local folder ("file:../shared") is the user's own code, like a v2 link.
  if (version.startsWith("file:")) return { link: true };
  // v1 keeps what a package needs in "requires"; its "dependencies" are the copies nested inside it.
  const dependencies = isObject(entry.requires) ? entry.requires : undefined;
  const alias = /^npm:(@[^/@]+\/[^@]+|[^@]+)@(.+)$/.exec(version);
  return alias ? { name: alias[1], version: alias[2], dev, dependencies } : { version, dev, dependencies };
}

/**
 * Tracker 7.2. A package is direct when the user's own code declares it. "Own code" is every
 * lockfile key outside node_modules: the root (""), workspaces ("packages/web") and folders
 * linked with file: ("../shared"). Each declared name is looked up the way Node does it, so the
 * copy that folder really uses is the one marked direct, not every copy with that name.
 */
function findDirectPaths(packages: Record<string, unknown>): Set<string> {
  const direct = new Set<string>();
  for (const [folder, value] of Object.entries(packages)) {
    if (folder.includes(NODE_MODULES) || !isObject(value)) continue;
    const entry: PackageEntry = value;
    const declared = [
      ...keysOf(entry.dependencies),
      ...keysOf(entry.devDependencies),
      ...keysOf(entry.optionalDependencies),
      ...keysOf(entry.peerDependencies),
    ];
    for (const name of declared) {
      const found = resolveFrom(packages, folder, name);
      if (found !== undefined) direct.add(found);
    }
  }
  return direct;
}

/**
 * Tracker 12.2, D40. For each lockfile key, the keys that load it: every entry's dependencies,
 * optionalDependencies and peerDependencies, looked up the way Node does (resolveFrom), so each
 * requirer points at the copy it really gets. devDependencies count only for the user's own
 * folders: npm doesn't install a package's own devDependencies.
 */
function findRequirers(packages: Record<string, unknown>): Map<string, Set<string>> {
  const requirers = new Map<string, Set<string>>();
  const budget = { characters: MAX_LOOKUP_CHARACTERS };
  for (const [key, value] of Object.entries(packages)) {
    if (!isObject(value)) continue;
    const entry: PackageEntry = value;
    const own = !key.includes(NODE_MODULES);
    const required = [
      ...keysOf(entry.dependencies),
      ...keysOf(entry.optionalDependencies),
      ...keysOf(entry.peerDependencies),
      ...(own ? keysOf(entry.devDependencies) : []),
    ];
    for (const name of required) {
      const found = resolveFrom(packages, key, name, budget);
      // Over budget: a file crafted to make lookups explode. No paths for it, rather than a stuck server.
      if (budget.characters < 0) return new Map();
      if (found === undefined || found === key) continue;
      requirers.set(found, (requirers.get(found) ?? new Set<string>()).add(key));
    }
  }
  return requirers;
}

/**
 * The lockfile key Node would load `name` from when required in `folder`: the folder's own
 * node_modules, then each parent folder's, up to the project root. A folder outside the project
 * ("../shared") stops at "..": the project's node_modules is not one of its parents.
 */
function resolveFrom(
  packages: Record<string, unknown>,
  folder: string,
  name: string,
  budget: { characters: number } = { characters: Infinity },
): string | undefined {
  let dir = folder;
  for (;;) {
    const key = (dir === "" ? "" : `${dir}/`) + NODE_MODULES + name;
    budget.characters -= key.length;
    if (budget.characters < 0) return undefined;
    if (Object.hasOwn(packages, key)) return key;
    if (dir === "" || dir.split("/").every((part) => part === "..")) return undefined;
    dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
  }
}
