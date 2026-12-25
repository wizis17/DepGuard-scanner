/**
 * Strict readers for what a person types or sends about a GitHub repo (tracker 13.4, D49). Their
 * results are the only text that goes into a GitHub API path, so DepGuard can never be pointed at
 * another host or another API route (no SSRF).
 */
export interface RepoName {
  owner: string;
  name: string;
}

// GitHub's own rules: owner 1–39 letters, digits or single inner hyphens; repo 1–100 of A–Z a–z 0–9 . _ -
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * `https://github.com/owner/repo` and its usual variants (no scheme, `www.`, a trailing `/` or
 * `.git`, a `/tree/…` or `/blob/…` page), or `owner/repo` alone. Anything else is null.
 */
export function parseRepoLink(text: string): RepoName | null {
  let rest = text.trim();
  if (/[?#\s]/.test(rest)) return null;

  const withHost = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(.*)$/i.exec(rest);
  if (withHost) {
    rest = withHost[1]!;
  } else if (/[:@.]/.test(rest.split("/")[0]!) || rest.split("/").length !== 2) {
    // No host: only the bare "owner/repo" form. A first part with ":", "@" or "." is some other host.
    return null;
  }

  const [owner, rawName, kind, ...more] = rest.split("/");
  if (owner === undefined || rawName === undefined) return null;
  const tail = kind === undefined || (kind === "" && more.length === 0) || ((kind === "tree" || kind === "blob") && more.length > 0);
  if (!tail) return null;
  if (more.some((part) => part === ".." || part === ".")) return null;

  const name = rawName.endsWith(".git") ? rawName.slice(0, -4) : rawName;
  if (!OWNER.test(owner) || !NAME.test(name) || name === "." || name === "..") return null;
  return { owner, name };
}

/** Half a surrogate pair: not real text, and encodeURIComponent throws on it (tracker 14.3). */
const HALF_CHARACTER = /\p{Surrogate}/u;

/** A branch name that is safe to send (git's ref rules, a little stricter). */
export function isBranchName(text: string): boolean {
  if (text.length === 0 || text.length > 255 || HALF_CHARACTER.test(text)) return false;
  if (/[\u0000- \u007f~^:?*[\\]/.test(text)) return false;
  if (text.includes("..") || text.includes("@{") || text.includes("//")) return false;
  return !/^[/.]|[/.]$/.test(text);
}

/** A lockfile path from "Find lockfiles": inside the repo, outside node_modules. */
export function isLockfilePath(text: string): boolean {
  const parts = text.split("/");
  if (parts[parts.length - 1] !== "package-lock.json" || HALF_CHARACTER.test(text)) return false;
  return parts.every((part) => part !== "" && part !== "." && part !== ".." && part !== "node_modules" && !/[\u0000-\u001f\\]/.test(part));
}

/** A full commit SHA, as GitHub writes it. */
export function isCommitSha(text: string): boolean {
  return /^[0-9a-f]{40}$/.test(text);
}
