/**
 * Tracker 8.2: does package.json still match the lockfile? If it was edited without running
 * `npm install`, the lockfile (which is what DepGuard scans) is out of date. The rules follow
 * what `npm ci` refuses: a declared package that isn't installed, or an installed version that
 * doesn't satisfy the declared range. Lockfile v2/v3 also record package.json as it was when the
 * lockfile was written (the root "" entry), so packages removed or moved since can be named too.
 *
 * These are warnings, not errors: the scan still runs on the lockfile. Both files are untrusted
 * input; every field is type-checked, and nothing is executed.
 */
import semver from "semver";
import { checkLockfileShape } from "./lockfile.js";

export interface ManifestWarning {
  /** The package the warning is about; null for a warning about the files themselves. */
  package: string | null;
  message: string;
}

/** Same precedence as npm: an optional dependency overrides a normal one of the same name. */
const GROUPS = ["optionalDependencies", "dependencies", "devDependencies", "peerDependencies"] as const;

type Declared = Map<string, { group: (typeof GROUPS)[number]; spec: string }>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** "npm:lodash@^4.17.0" → "^4.17.0"; anything else unchanged. */
const ALIAS = /^npm:(?:@[^/@]+\/[^@]+|[^@]+)@(.+)$/;
const rangeOf = (spec: string) => ALIAS.exec(spec)?.[1] ?? spec;

/** The packages a package.json (or a lockfile's record of one) declares, with group and spec. */
function declaredIn(entry: unknown): Declared {
  const declared: Declared = new Map();
  if (!isObject(entry)) return declared;
  for (const group of GROUPS) {
    const deps = entry[group];
    if (!isObject(deps)) continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec === "string" && !declared.has(name)) declared.set(name, { group, spec });
    }
  }
  return declared;
}

export function compareWithManifest(lockfile: Record<string, unknown>, manifest: Record<string, unknown>): ManifestWarning[] {
  const shape = checkLockfileShape(lockfile);
  if (!shape.ok) return [];

  /** The version the project gets for `name`: the top-level copy, where Node looks first. */
  const installedVersion = (name: string): string | undefined => {
    const entry = shape.layout === "packages" ? shape.packages[`node_modules/${name}`] : shape.tree[name];
    if (!isObject(entry) || typeof entry.version !== "string") return undefined;
    return rangeOf(entry.version); // v1 writes an alias's version as "npm:lodash@4.17.15"
  };
  // What package.json said when the lockfile was written. Lockfile v1 doesn't record it.
  const recorded: Declared | null = shape.layout === "packages" ? declaredIn(shape.packages[""]) : null;
  const wanted = declaredIn(manifest);

  const warnings: ManifestWarning[] = [];
  const warn = (name: string, message: string) => warnings.push({ package: name, message });

  for (const [name, { group, spec }] of wanted) {
    const installed = installedVersion(name);
    if (installed === undefined) {
      warn(name, `"${name}" is in package.json but not in the lockfile, so it wasn't scanned.`);
      continue;
    }
    const before = recorded?.get(name);
    if (before && before.group !== group) {
      warn(name, `"${name}" is in ${group} in package.json, but in ${before.group} in the lockfile.`);
    }
    const range = rangeOf(spec);
    if (semver.validRange(range) !== null && semver.valid(installed) !== null) {
      if (!semver.satisfies(installed, range)) {
        warn(name, `"${name}": package.json asks for ${spec}, but the lockfile has ${installed}.`);
      }
    } else if (before && before.spec !== spec) {
      // Not a version range (git, a tag, a file): only the text can be compared.
      warn(name, `"${name}": package.json asks for ${spec}, but the lockfile was made for ${before.spec}.`);
    }
  }
  for (const name of recorded?.keys() ?? []) {
    if (!wanted.has(name)) warn(name, `"${name}" is in the lockfile but no longer in package.json.`);
  }

  // By package name (code-point order), keeping each package's warnings in the order above.
  warnings.sort((a, b) => (a.package! < b.package! ? -1 : a.package! > b.package! ? 1 : 0));

  const { name: manifestName } = manifest;
  const lockfileName = lockfile.name;
  if (typeof manifestName === "string" && typeof lockfileName === "string" && manifestName !== lockfileName) {
    warnings.unshift({
      package: null,
      message: `package.json is for "${manifestName}", but the lockfile is for "${lockfileName}". Check that both files come from the same project.`,
    });
  }
  return warnings;
}
