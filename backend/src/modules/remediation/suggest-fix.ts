import type { PathStep } from "../scans/dependency-paths.js";

/**
 * Tracker 13.1, D46. What a developer can do about one finding. DepGuard only shows this as
 * text; it never runs a command or changes the project (guide §12).
 */
export type Remediation =
  /** A direct dependency: upgrade it. `command` is null when a part failed the safety patterns. */
  | { kind: "upgrade"; packageName: string; fixedVersion: string; command: string | null }
  /**
   * A transitive dependency: force the fixed version with an `overrides` entry (scoped to the parent when it is known), then `npm install`.
   * `parent` is the package that brings it in (null when unknown). No version is ever named for it (D3).
   */
  | { kind: "override"; packageName: string; fixedVersion: string; parent: string | null; override: string | null; command: string | null }
  /** No fixed version is known. */
  | { kind: "none" };

export interface FixInput {
  packageName: string;
  fixedVersion: string | null;
  isDirect: boolean;
  isDev: boolean;
}

/*
 * Names, versions and folders come from an uploaded lockfile and from OSV, and the command is
 * pasted into a terminal. A command is built only when every part matches these patterns; an
 * unsafe part is never escaped or trimmed, it just means no command.
 */
const NAME = /^(?:@[A-Za-z0-9_~][A-Za-z0-9._~-]*\/)?[A-Za-z0-9_~][A-Za-z0-9._~-]*$/;
const MAX_NAME_LENGTH = 214;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** Not starting with `~` or `@`: shells turn a leading `~` into the home folder, and PowerShell reads `@x` as splatting. */
const FOLDER = /^[A-Za-z0-9_][A-Za-z0-9._@~/-]*$/;

const safeName = (name: string) => name.length <= MAX_NAME_LENGTH && NAME.test(name);
const safeVersion = (version: string) => VERSION.test(version);
const safeFolder = (folder: string) => FOLDER.test(folder) && !folder.split("/").includes("..");

/** The package that brings in the last step: the first package step before it. */
function parentOf(path: PathStep[] | undefined): string | null {
  const parent = path?.slice(0, -1).find((step) => step.kind === "package");
  return parent?.kind === "package" ? parent.name : null;
}

function upgradeCommand(finding: FixInput, fixedVersion: string, path: PathStep[] | undefined): string | null {
  if (!safeName(finding.packageName) || !safeVersion(fixedVersion)) return null;
  const first = path?.[0];
  const folder = first?.kind === "folder" ? first.folder : null;
  if (folder !== null && !safeFolder(folder)) return null;
  const dev = finding.isDev ? "-D " : "";
  const workspace = folder === null ? "" : ` -w ${folder}`;
  return `npm install ${dev}${finding.packageName}@${fixedVersion}${workspace}`;
}

/** The advice for one finding, from its shortest dependency path (undefined for scans before 12.2). */
export function suggestFix(finding: FixInput, shortestPath: PathStep[] | undefined): Remediation {
  const { packageName, fixedVersion } = finding;
  if (fixedVersion === null) return { kind: "none" };

  if (finding.isDirect) {
    return { kind: "upgrade", packageName, fixedVersion, command: upgradeCommand(finding, fixedVersion, shortestPath) };
  }

  const parent = parentOf(shortestPath);
  const safe = safeName(packageName) && safeVersion(fixedVersion);
  const entry = `{ "${packageName}": "${fixedVersion}" }`;
  // Scoped to the parent when it is known, so only that copy changes: an unscoped override sets every
  // copy in the tree to this exact version, and npm refuses one that clashes with the project's own dependency.
  const override = !safe ? null : parent !== null && safeName(parent) ? `"overrides": { "${parent}": ${entry} }` : `"overrides": ${entry}`;
  return {
    kind: "override",
    packageName,
    fixedVersion,
    parent,
    override,
    command: override === null ? null : "npm install",
  };
}
