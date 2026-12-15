import semver from "semver";
import { z } from "zod";
import type { OsvRecord } from "../osv/osv-client.js";

/**
 * Tracker 10.1. Whether one installed package version is inside an advisory's affected ranges.
 *
 * - `affected`: `ranges` are the spans that contain the version, written the way npm writes
 *   ranges ("<4.17.21", ">=1.4.1 <=1.4.2", "*"), or the version itself when the advisory lists it.
 * - `cannot-tell`: the advisory or the version can't be compared; `reason` says why, for the user.
 */
export type AdvisoryMatch =
  | { status: "affected"; ranges: string[] }
  | { status: "not-affected" }
  | { status: "cannot-tell"; reason: string };

export interface InstalledPackage {
  name: string;
  version: string;
}

/** Only the part needed to tell whether an `affected` entry is about this npm package. */
const EntryPackageSchema = z.looseObject({ package: z.looseObject({ ecosystem: z.literal("npm"), name: z.string() }) });

const EntrySchema = z.looseObject({
  ranges: z.array(z.looseObject({ type: z.string(), events: z.array(z.unknown()) })).optional(),
  versions: z.array(z.string()).optional(),
});

/**
 * One kind per event, as the OSV spec requires. `limit` is left out on purpose: the spec says
 * numbered versions shouldn't use it, so a range that does is reported as unreadable rather than
 * guessed at.
 */
const EventSchema = z.union([
  z.strictObject({ introduced: z.string() }),
  z.strictObject({ fixed: z.string() }),
  z.strictObject({ last_affected: z.string() }),
]);

type EventKind = "introduced" | "fixed" | "last_affected";
interface RangeEvent {
  kind: EventKind;
  version: string;
}

/** OSV's "0" in `introduced` means "before every version". */
const ZERO = "0";

/** SemVer 2.0 precedence (pre-releases included, build metadata ignored), with "0" first. */
function compare(a: string, b: string) {
  if (a === b) return 0;
  if (a === ZERO) return -1;
  if (b === ZERO) return 1;
  return semver.compare(a, b);
}

const isSemver = (version: string) => semver.parse(version) !== null;

/**
 * The OSV spec's IncludedInRanges for one range: walk the events in version order; an
 * `introduced` at or below the version opens a span, a `fixed` at or below it or a
 * `last_affected` below it closes the span. Returns the open span as text, or null.
 *
 * Deliberately not semver.satisfies: npm's range check skips pre-releases of other versions,
 * so "13.4.19-canary.1" wouldn't count as below a fix in "13.4.20-canary.13".
 */
function spanContaining(events: RangeEvent[], version: string): string | null {
  const sorted = [...events].sort((a, b) => compare(a.version, b.version));
  let start: string | null = null;
  for (const event of sorted) {
    if (event.kind === "introduced" && compare(version, event.version) >= 0) start ??= event.version;
    else if (event.kind === "fixed" && compare(version, event.version) >= 0) start = null;
    else if (event.kind === "last_affected" && compare(version, event.version) > 0) start = null;
  }
  if (start === null) return null;

  const from = start;
  const end = sorted.find(
    (event) =>
      event.kind !== "introduced" &&
      compare(event.version, from) >= 0 &&
      (event.kind === "fixed" ? compare(version, event.version) < 0 : compare(version, event.version) <= 0),
  );
  const upper = end ? `${end.kind === "fixed" ? "<" : "<="}${end.version}` : "";
  if (from === ZERO) return upper || "*";
  return upper ? `>=${from} ${upper}` : `>=${from}`;
}

/**
 * Follows the OSV spec's IsVulnerable: a version is affected if any entry for the package lists
 * it in `versions` or puts it inside one of its SEMVER or ECOSYSTEM ranges (npm's ECOSYSTEM
 * versions are SemVer too). GIT ranges are commit hashes, so they're skipped.
 *
 * A match found anywhere wins over a range that couldn't be read; "not affected" is only given
 * when every relevant range could be read.
 */
export function matchAdvisory(record: OsvRecord, installed: InstalledPackage): AdvisoryMatch {
  if (record.withdrawn) return { status: "not-affected" };

  const unreadable = `Advisory ${record.id} gives a range for ${installed.name} that DepGuard can't read`;
  const installedIsSemver = isSemver(installed.version);
  const ranges = new Set<string>();
  let problem: string | null = null;

  for (const raw of record.affected ?? []) {
    const about = EntryPackageSchema.safeParse(raw);
    if (!about.success || about.data.package.name !== installed.name) continue;

    const entry = EntrySchema.safeParse(raw);
    if (!entry.success) {
      problem ??= unreadable;
      continue;
    }
    if (entry.data.versions?.includes(installed.version)) ranges.add(installed.version);

    for (const range of entry.data.ranges ?? []) {
      if (range.type !== "SEMVER" && range.type !== "ECOSYSTEM") continue;

      const parsed = z.array(EventSchema).safeParse(range.events);
      if (!parsed.success) {
        problem ??= unreadable;
        continue;
      }
      const events = parsed.data.map((event) => {
        const [kind, version] = Object.entries(event)[0] as [EventKind, string];
        return { kind, version };
      });
      const odd = events.find(({ kind, version }) => !(kind === "introduced" && version === ZERO) && !isSemver(version));
      if (odd) {
        problem ??= `Advisory ${record.id} gives a range for ${installed.name} with "${odd.version}", which isn't a SemVer version`;
        continue;
      }
      if (!installedIsSemver) {
        problem ??= `Installed version "${installed.version}" isn't a SemVer version`;
        continue;
      }

      const span = spanContaining(events, installed.version);
      if (span) ranges.add(span);
    }
  }

  if (ranges.size > 0) return { status: "affected", ranges: [...ranges] };
  if (problem) return { status: "cannot-tell", reason: problem };
  return { status: "not-affected" };
}
