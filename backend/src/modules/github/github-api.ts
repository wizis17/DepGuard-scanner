import { z } from "zod";
import { MAX_UPLOAD_BYTES } from "../scan-files/json-file.js";
import type { RepoName } from "./repo-link.js";

/** Why a GitHub call didn't give what DepGuard needs (tracker 13.4, D49). */
export type GitHubProblem =
  | { kind: "repo-not-found" }
  | { kind: "branch-not-found" }
  | { kind: "too-large" }
  | { kind: "rate-limited"; resetAt: Date | null }
  | { kind: "unauthorized" }
  | { kind: "unavailable" };

export class GitHubApiError extends Error {
  constructor(readonly problem: GitHubProblem) {
    super(`GitHub: ${problem.kind}`);
    this.name = "GitHubApiError";
  }
}

export interface LockfileList {
  /** GitHub's own spelling, "owner/name". */
  repo: string;
  branch: string;
  /** The branch's commit when it was looked up; the scan reads its files at this commit. */
  commit: string;
  /** Root first, then alphabetical; never inside node_modules. */
  lockfiles: string[];
  /** GitHub cut the file list short, so only the root was looked for. */
  truncated: boolean;
}

export interface RepoListItem {
  fullName: string;
  defaultBranch: string;
  pushedAt: string | null;
  description: string | null;
}

export interface GitHubApi {
  findLockfiles(repo: RepoName, branch: string | null, token: string | null): Promise<LockfileList>;
  /** The file's bytes, or null when GitHub has no such file (404). */
  readFile(repo: RepoName, commit: string, path: string, token: string | null): Promise<Buffer | null>;
  listRepos(token: string): Promise<RepoListItem[]>;
}

const API = "https://api.github.com";
const LOCKFILE = "package-lock.json";
const MAX_REDIRECTS = 3;

const RepoAnswer = z.object({ full_name: z.string(), default_branch: z.string() });
const BranchAnswer = z.object({ commit: z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/) }) });
const TreeAnswer = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.string() })),
});
const ReposAnswer = z.array(
  z.object({ full_name: z.string(), default_branch: z.string(), pushed_at: z.string().nullable(), description: z.string().nullable() }),
);

const fail = (problem: GitHubProblem): never => {
  throw new GitHubApiError(problem);
};

/** True for a lockfile DepGuard can offer: named package-lock.json, not inside any node_modules. */
function isOfferedLockfile(path: string) {
  const parts = path.split("/");
  return parts[parts.length - 1] === LOCKFILE && !parts.includes("node_modules");
}

/** Root first, then by path. */
const byRootFirst = (a: string, b: string) => (a === LOCKFILE ? -1 : b === LOCKFILE ? 1 : a < b ? -1 : a > b ? 1 : 0);

/**
 * GitHub's REST API, read-only, for public repos. Only `https://api.github.com` is ever called, also
 * when GitHub redirects (a renamed repo), and every path part is URL-encoded. Any answer DepGuard can't use becomes a GitHubApiError.
 */
export function createGitHubApi(options: { fetch?: typeof fetch; timeoutMs?: number; maxFileBytes?: number } = {}): GitHubApi {
  const { fetch: fetchImpl = fetch, timeoutMs = 10_000, maxFileBytes = MAX_UPLOAD_BYTES } = options;

  /** The answer, or null for a 404; every other failure is thrown as its problem. */
  async function call(path: string, token: string | null, accept = "application/vnd.github+json"): Promise<Response | null> {
    const headers: Record<string, string> = { Accept: accept, "User-Agent": "DepGuard", "X-GitHub-Api-Version": "2022-11-28" };
    if (token !== null) headers.Authorization = `Bearer ${token}`;
    const signal = AbortSignal.timeout(timeoutMs); // one limit for the call and its redirects together
    let url = `${API}${path}`;
    let response: Response;
    try {
      for (let hop = 0; ; hop++) {
        // Redirects are followed here, not by fetch, so each new address is checked first (tracker 14.3).
        response = await fetchImpl(url, { headers, signal, redirect: "manual" });
        const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
        if (location === null) break;
        const next = new URL(location, url);
        if (next.origin !== API || hop === MAX_REDIRECTS) return fail({ kind: "unavailable" });
        await response.body?.cancel().catch(() => {});
        url = next.href;
      }
    } catch {
      return fail({ kind: "unavailable" });
    }
    if (response.ok) return response;
    if (response.status === 404) return null;
    if (response.status === 401) return fail({ kind: "unauthorized" });
    if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) {
      const reset = Number(response.headers.get("x-ratelimit-reset"));
      return fail({ kind: "rate-limited", resetAt: Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000) : null });
    }
    return fail({ kind: "unavailable" });
  }

  async function readJson<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    try {
      return schema.parse(await response.json());
    } catch {
      return fail({ kind: "unavailable" });
    }
  }

  /** Reads the body up to the limit, and cancels the download past it. */
  async function readCapped(response: Response): Promise<Buffer> {
    if (!response.body) return Buffer.alloc(0);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxFileBytes) {
          await reader.cancel().catch(() => {});
          return fail({ kind: "too-large" });
        }
        chunks.push(value);
      }
    } catch (error) {
      if (error instanceof GitHubApiError) throw error;
      return fail({ kind: "unavailable" });
    }
    return Buffer.concat(chunks);
  }

  const repoPath = ({ owner, name }: RepoName) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

  return {
    async findLockfiles(repo, branch, token) {
      const repoAnswer = await call(repoPath(repo), token);
      if (!repoAnswer) return fail({ kind: "repo-not-found" });
      const { full_name, default_branch } = await readJson(repoAnswer, RepoAnswer);
      const chosen = branch ?? default_branch;

      const branchAnswer = await call(`${repoPath(repo)}/branches/${encodeURIComponent(chosen)}`, token);
      if (!branchAnswer) return fail({ kind: "branch-not-found" });
      const commit = (await readJson(branchAnswer, BranchAnswer)).commit.sha;

      const treeAnswer = await call(`${repoPath(repo)}/git/trees/${commit}?recursive=1`, token);
      if (!treeAnswer) return fail({ kind: "unavailable" });
      const { truncated, tree } = await readJson(treeAnswer, TreeAnswer);
      const found = tree.filter((entry) => entry.type === "blob" && isOfferedLockfile(entry.path)).map((entry) => entry.path);
      let lockfiles = truncated ? found.filter((path) => path === LOCKFILE) : found.sort(byRootFirst);
      if (truncated && lockfiles.length === 0) {
        // GitHub cut the list off, maybe before the root (a big vendor folder sorts first): look in
        // the root folder itself rather than say there is no lockfile.
        const rootAnswer = await call(`${repoPath(repo)}/git/trees/${commit}`, token);
        if (!rootAnswer) return fail({ kind: "unavailable" });
        const root = await readJson(rootAnswer, TreeAnswer);
        lockfiles = root.tree.some((entry) => entry.type === "blob" && entry.path === LOCKFILE) ? [LOCKFILE] : [];
      }

      return { repo: full_name, branch: chosen, commit, lockfiles, truncated };
    },

    async readFile(repo, commit, path, token) {
      const encoded = path.split("/").map(encodeURIComponent).join("/");
      const answer = await call(`${repoPath(repo)}/contents/${encoded}?ref=${encodeURIComponent(commit)}`, token, "application/vnd.github.raw+json");
      return answer ? readCapped(answer) : null;
    },

    async listRepos(token) {
      const answer = await call("/user/repos?visibility=public&sort=pushed&per_page=100", token);
      if (!answer) return fail({ kind: "unavailable" });
      return (await readJson(answer, ReposAnswer)).map((r) => ({
        fullName: r.full_name,
        defaultBranch: r.default_branch,
        pushedAt: r.pushed_at,
        description: r.description,
      }));
    },
  };
}
