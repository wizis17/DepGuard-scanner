/** One package found in a scan's lockfile (guide §10, Dependency). */
export interface DependencyRow {
  id: string;
  name: string;
  version: string;
  isDirect: boolean;
  isDev: boolean;
  /** Where the lockfile puts it, e.g. "node_modules/a/node_modules/b". */
  path: string | null;
  /** Why OSV gave no usable answer for this package (tracker 9.3); null if it was checked or the scan hasn't run yet. */
  uncheckedReason: string | null;
}

/** Like ProjectStore: every method takes the signed-in user's id and only sees that user's data. */
export interface ScanStore {
  /** The scan's packages in display order (see compareDependencies); null if the scan isn't the user's. */
  listDependencies(scanId: string, userId: string): Promise<DependencyRow[] | null>;
}

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * By name (code-point order), then the direct copy before nested copies, then by path. Sorted in
 * code rather than SQL so the order doesn't depend on the database's collation: the Alpine image
 * we use sorts by code point, but glibc's en_US ignores punctuation ("@types/ms" among the t's).
 */
export function compareDependencies(a: DependencyRow, b: DependencyRow) {
  return byCodePoint(a.name, b.name) || Number(b.isDirect) - Number(a.isDirect) || byCodePoint(a.path ?? "", b.path ?? "");
}
