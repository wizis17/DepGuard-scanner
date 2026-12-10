/**
 * npm package-lock.json parser (lockfile v2/v3 "packages" section).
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
  dev?: unknown;
  link?: unknown;
  dependencies?: unknown;
  devDependencies?: unknown;
  optionalDependencies?: unknown;
  peerDependencies?: unknown;
}

const NODE_MODULES = "node_modules/";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const keysOf = (value: unknown): string[] => (isObject(value) ? Object.keys(value) : []);

/** Keys a package.json has; used to spot one picked by mistake. */
const MANIFEST_KEYS = ["dependencies", "devDependencies", "scripts", "version", "name"];

export type LockfileShape =
  | { ok: true; lockfileVersion: number; packages: Record<string, unknown> }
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
  if (json.lockfileVersion === 1 && json.packages === undefined) {
    return fail("Lockfile version 1 isn't supported yet. Run npm install with npm 7 or later to update it.");
  }
  if (!isObject(json.packages)) {
    return fail('This isn\'t a valid package-lock.json (no "packages" section).');
  }
  return { ok: true, lockfileVersion: json.lockfileVersion, packages: json.packages };
}

const fail = (message: string): LockfileShape => ({ ok: false, message });

export function parseLockfile(text: string): ParsedLockfile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LockfileParseError("This file isn't valid JSON.");
  }

  if (!isObject(json)) throw new LockfileParseError("This file must contain a JSON object, like the files npm writes.");
  return readLockfile(json);
}

/** Same as parseLockfile, for a file that has already been parsed as JSON (the upload route). */
export function readLockfile(json: Record<string, unknown>): ParsedLockfile {
  const shape = checkLockfileShape(json);
  if (!shape.ok) throw new LockfileParseError(shape.message);
  const { packages } = shape;

  const directPaths = findDirectPaths(packages);

  const dependencies: LockfileDependency[] = [];
  const skipped: SkippedEntry[] = [];
  for (const [path, value] of Object.entries(packages)) {
    // Root project and workspace source folders are the user's own code.
    if (!path.includes(NODE_MODULES)) continue;
    if (!isObject(value)) {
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
    // Folder name; for an alias ("my-lodash": "npm:lodash@…") this is the alias.
    const installName = path.slice(path.lastIndexOf(NODE_MODULES) + NODE_MODULES.length);
    dependencies.push({
      name: typeof entry.name === "string" ? entry.name : installName,
      version: entry.version,
      isDirect: directPaths.has(path),
      isDev: entry.dev === true,
      path,
    });
  }
  return { dependencies, skipped };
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
 * The lockfile key Node would load `name` from when required in `folder`: the folder's own
 * node_modules, then each parent folder's, up to the project root. A folder outside the project
 * ("../shared") stops at "..": the project's node_modules is not one of its parents.
 */
function resolveFrom(packages: Record<string, unknown>, folder: string, name: string): string | undefined {
  let dir = folder;
  for (;;) {
    const key = (dir === "" ? "" : `${dir}/`) + NODE_MODULES + name;
    if (Object.hasOwn(packages, key)) return key;
    if (dir === "" || dir.split("/").every((part) => part === "..")) return undefined;
    dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
  }
}
