# 13.4 Scan a GitHub Repository Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any signed-in account can paste a public GitHub repo link and scan its npm lockfile. An account that has connected GitHub can also pick from its own public repos.

**Architecture:** A new `backend/src/modules/github/` module holds four parts:
- a strict link and path parser;
- a GitHub REST client with an injectable `fetch`;
- an encrypted connection store;
- two routers: import routes under `/api/projects/:projectId/github/*`, and connection routes under `/api/github/*` plus the connect callback.

The upload's file checks move into one shared function, so a GitHub import and an upload run the exact same checks and parsing. On the frontend, the project page gets "Upload files" and "From GitHub" tabs.

**Tech Stack:** Express 5, Prisma 7, TypeScript, Vitest, Node `crypto` (AES-256-GCM), React 19, Testing Library. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-21-github-repo-import-design.md`

## Global Constraints

- **Git:** the user commits. No task commits. Each task ends with its files listed for the user's `git add`.
- **Migration** `github_repo_import`:
  - table `github_connections` with `id` uuid, `userId` unique (FK to users, cascade), `githubUserId` text, `login` text, `tokenCiphertext` text, `connectedAt` timestamp default now;
  - nullable `scans.sourceRepo`, `scans.sourceRef` and `scans.sourceCommit`.
  - Make it with `npx prisma migrate diff` (as in 13.3, since `migrate dev` won't run non-interactively). Read the SQL, apply it with `npx prisma migrate deploy`, then run `npm run db:test:prepare`.
- **Env:** `GITHUB_TOKEN_KEY` is optional; blank counts as unset. When set, it must base64-decode to exactly 32 bytes, or startup fails with "GITHUB_TOKEN_KEY must be 32 random bytes in base64 (see backend/.env.example)". `.env.example` gets a commented placeholder and `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. `.env` is never touched.
- **When things are set up:**
  - **Connect:** on only when `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `GITHUB_TOKEN_KEY` are all set.
  - **Paste a link:** always on.
- **GitHub calls:**
  - only to `https://api.github.com`;
  - headers `Accept: application/vnd.github+json` (raw file reads use `application/vnd.github.raw+json`), `User-Agent: DepGuard`, `X-GitHub-Api-Version: 2022-11-28`, and `Authorization: Bearer <token>` only when connected;
  - a 10 s timeout per call.
- **Connect OAuth:** the authorize URL has no `scope` parameter. `redirect_uri` is `GITHUB_CALLBACK_URL + "/connect"`.
- **Connect state cookie:** `depguard_github_connect`. Its value is `<32 random bytes base64url>.<projectId or empty>`. It is httpOnly, `SameSite=Lax`, Secure when `secureCookies` is on, uses `path=/api/auth/github/callback/connect` and lasts 10 minutes. Every outcome clears it.
- **Import limit:** 30 per user per hour, shared by the two import routes. The answer is 429 `{ error: "Too many GitHub imports. Try again later." }`.
- **File cap:** 5 MB (`MAX_UPLOAD_BYTES`), enforced while reading the body.
- **Exact copy:**

  | When | Status | Text |
  | --- | --- | --- |
  | Bad link | 400, field `repo` | "Paste a GitHub repository link, like https://github.com/owner/repo." |
  | Bad branch | 400, field `branch` | "That isn't a valid branch name." |
  | Repo 404 | 400, field `repo` | "We couldn't find that repository. It may be private: DepGuard reads public repositories only." |
  | Branch 404 | 400, field `branch` | "That branch doesn't exist in this repository." |
  | No lockfile | 400, field `repo` | "No package-lock.json in this branch. DepGuard scans npm projects that commit their lockfile." |
  | GitHub limit, not connected | 429 | "GitHub's request limit is used up until HH:MM. Connect GitHub to get your own limit." |
  | GitHub limit, connected | 429 | "GitHub's request limit is used up until HH:MM." |
  | Revoked token | 409 | "Your GitHub connection has expired. Connect again." |
  | Other GitHub failure | 502 | "GitHub didn't answer. Try again." |
  | Repos while not connected | 409 | "Connect GitHub first" |
  | Truncated tree (frontend note) | | "This repository is too big to search, so only the root lockfile is offered." |
  | `?github=connected` | | "GitHub connected." |
  | `?github=cancelled` | | "Connecting GitHub was cancelled." |
  | `?github=failed` | | "Connecting GitHub didn't work. Try again." |

  `HH:MM` is the UTC time from `x-ratelimit-reset`, followed by " UTC". When the header is missing, the text is "GitHub's request limit is used up. Try again later." (with the same connect hint when not connected).
- **The token** never appears in a response body, a redirect URL or a log line.

## Review Focus

1. **Look-alike links:** `https://github.com.evil.com/a/b`, `https://evil.com/github.com/a/b`, `https://github.com/a`, `https://github.com/a/b/../c` and `ftp://github.com/a/b` are all rejected. `https://github.com/a/b/tree/main/x` gives `a/b`. Pinned in Task 3.
2. **A file larger than 5 MB with no `Content-Length`** stops with `too-large` without buffering the whole body. Pinned in Task 3 (the fake streams 6 MB in 64 KB chunks).
3. **Lockfiles under `node_modules`** in the tree are never offered, and the root `package-lock.json` comes first. Pinned in Task 3.
4. **Someone else's project or an unknown project** gets 404, and GitHub is never called (the fake records 0 calls). Pinned in Task 4.
5. **A connect callback with no session, no state cookie or a wrong state** stores nothing and saves no token. Pinned in Task 5.

---

### Task 1: Encryption helper and `GITHUB_TOKEN_KEY`

**Files:**
- Create: `backend/src/modules/github/secret-box.ts`, `backend/src/modules/github/secret-box.test.ts`
- Modify: `backend/src/config/env-schema.ts`, `backend/src/config/env-schema.test.ts`, `backend/.env.example`

**Interfaces:**
- Produces:
```ts
export interface SecretBox { seal(plain: string): string; open(sealed: string): string }
export function createSecretBox(key: Buffer): SecretBox; // throws RangeError unless key.length === 32
export function readTokenKey(base64: string): Buffer | null; // null unless it decodes to 32 bytes
```
- `EnvSchema` output gains `GITHUB_TOKEN_KEY?: string`.

- [ ] **Step 1: Write the failing tests.**
  - `secret-box.test.ts`:
    - "round-trips a token": `open(seal("gho_abc"))` is `"gho_abc"`.
    - "never contains the plain text": the sealed text doesn't include `gho_abc`.
    - "seals the same text differently each time": two seals differ.
    - "refuses a tampered value": flipping one character of the ciphertext part makes `open` throw.
    - "refuses another key's value".
    - "needs a 32-byte key": a 16-byte key throws.
    - `readTokenKey`: a 32-byte base64 value gives a 32-byte Buffer; `"abc"` and a 31-byte value give null.
  - `env-schema.test.ts`:
    - a blank `GITHUB_TOKEN_KEY=` is undefined;
    - a valid key passes;
    - `"short"` fails with the exact message from Global Constraints.
- [ ] **Step 2: Run** `npx vitest run src/modules/github src/config`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
  - `seal` returns `v1.<iv>.<tag>.<ciphertext>`, each part base64url, using `aes-256-gcm` with a fresh 12-byte IV.
  - `open` checks the `v1` prefix and the four parts, and throws on anything else.
  - The env field uses `blankIsUnset`, with a `refine` using `readTokenKey`.
  - Add to `.env.example`, under the GitHub lines:
    ```
    # GITHUB_TOKEN_KEY=   (32 random bytes, base64)
    ```
    with the generation command beside it.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Hand over files:** `backend/src/modules/github/secret-box*.ts backend/src/config backend/.env.example`.

### Task 2: Migration, scan source and connection store

**Files:**
- Modify: `backend/prisma/schema.prisma`; generated migration `backend/prisma/migrations/<timestamp>_github_repo_import/migration.sql`
- Modify: `backend/src/modules/projects/project-store.ts`, `prisma-project-store.ts`, `backend/src/modules/scans/scan-store.ts`, `prisma-scan-store.ts` (`getScan` and `rescan`), `backend/src/test/memory-project-store.ts`
- Create: `backend/src/modules/github/connection-store.ts`, `prisma-connection-store.ts`, `prisma-connection-store.db.test.ts`, `backend/src/test/memory-connection-store.ts`
- Test: `backend/src/modules/projects/prisma-project-store.db.test.ts`, `backend/src/modules/scans/scan-again.routes.test.ts`

**Interfaces:**
- Produces (in `project-store.ts`):
```ts
export interface ScanSource { repo: string; ref: string; commit: string } // "owner/name", branch, 40-hex SHA
// NewScan gains:     source?: ScanSource;
// ScanSummary gains: source: ScanSource | null;
```
- `ScanDetail` (in `scan-store.ts`) gains `source: ScanSource | null`.
- `rescan` copies the source scan's `source`.
- Produces (in `connection-store.ts`):
```ts
export interface GitHubConnection { githubUserId: string; login: string; token: string }
export interface ConnectionStore {
  get(userId: string): Promise<GitHubConnection | null>;
  /** Insert or replace the user's one connection. */
  save(userId: string, connection: GitHubConnection): Promise<void>;
  remove(userId: string): Promise<boolean>;
}
export function createPrismaConnectionStore(prisma: PrismaClient, box: SecretBox): ConnectionStore;
// backend/src/test/memory-connection-store.ts:
export function createMemoryConnectionStore(): ConnectionStore & { rows: Map<string, GitHubConnection> };
```

- [ ] **Step 1: Change `schema.prisma`** (the model `GitHubConnection` mapped to `github_connections`, a relation on `User`, three nullable columns on `Scan`). Create, read and apply the migration as in Global Constraints. The SQL should only create the table, its unique index and FK, and add the three columns.
- [ ] **Step 2: Write the failing tests.**
  - DB test, connection store:
    - `save` then `get` returns the same values;
    - the raw row's `tokenCiphertext` doesn't contain the token;
    - a second `save` replaces the first (still one row);
    - `remove` gives true, then false;
    - deleting the user removes the row.
  - DB test, project store: `addScan` with `source` returns it in `ScanSummary.source` and in `get(...).scans[0].source`; an upload scan gives `source: null`.
  - Route test in `scan-again.routes.test.ts`: "Scan again keeps the GitHub source". Seed a scan with `source` in the memory store; the rescanned scan's `GET /api/scans/:id` has the same `source`.
- [ ] **Step 3: Run** `npx vitest run src/modules/github src/modules/projects src/modules/scans`. Expected: FAIL.
- [ ] **Step 4: Implement** the types and both stores (prisma and memory), mapping the three columns to `source` (all three set, or `null`).
- [ ] **Step 5: Run** the full backend suite with `npx vitest run`, plus `npx tsc --noEmit`. Expected: all pass. Fix any test fixtures that build `ScanSummary` or `ScanDetail` by adding `source: null`.
- [ ] **Step 6: Hand over files:** `backend/prisma backend/src/modules/projects backend/src/modules/scans backend/src/modules/github backend/src/test`.

### Task 3: Link parser and GitHub REST client

**Files:**
- Create: `backend/src/modules/github/repo-link.ts`, `repo-link.test.ts`, `github-api.ts`, `github-api.test.ts`
- Modify: `backend/src/modules/auth/github-client.ts`, `github-client.test.ts` (adds the connect client)

**Interfaces:**
- Produces (in `repo-link.ts`):
```ts
export interface RepoName { owner: string; name: string }
export function parseRepoLink(text: string): RepoName | null;
export function isBranchName(text: string): boolean;
export function isLockfilePath(text: string): boolean;
export function isCommitSha(text: string): boolean; // /^[0-9a-f]{40}$/
```
- Produces (in `github-api.ts`):
```ts
export type GitHubProblem =
  | { kind: "repo-not-found" } | { kind: "branch-not-found" } | { kind: "too-large" }
  | { kind: "rate-limited"; resetAt: Date | null } | { kind: "unauthorized" } | { kind: "unavailable" };
export class GitHubApiError extends Error { constructor(readonly problem: GitHubProblem) }
export interface LockfileList { repo: string; branch: string; commit: string; lockfiles: string[]; truncated: boolean }
export interface RepoListItem { fullName: string; defaultBranch: string; pushedAt: string | null; description: string | null }
export interface GitHubApi {
  findLockfiles(repo: RepoName, branch: string | null, token: string | null): Promise<LockfileList>;
  /** The file's bytes, or null when GitHub has no such file (404). */
  readFile(repo: RepoName, commit: string, path: string, token: string | null): Promise<Buffer | null>;
  listRepos(token: string): Promise<RepoListItem[]>;
}
export function createGitHubApi(options?: { fetch?: typeof fetch; timeoutMs?: number; maxFileBytes?: number }): GitHubApi;
```
- Produces (in `github-client.ts`):
```ts
export interface GitHubConnect {
  authorizeUrl(state: string): string;
  connect(code: string): Promise<{ id: string; login: string; token: string } | "failed">;
  /** Best effort: DELETE /applications/{client_id}/token with Basic auth; never throws. */
  revoke(token: string): Promise<void>;
}
export function createGitHubConnect(options: { clientId: string; clientSecret: string; callbackUrl: string; fetch?: typeof fetch; timeoutMs?: number }): GitHubConnect;
```

- [ ] **Step 1: Write the failing tests.**
  - **`repo-link.test.ts`:**
    - accepted, all giving `{owner:"octo-org", name:"my.repo_1"}`: `https://github.com/octo-org/my.repo_1`, `http://github.com/octo-org/my.repo_1/`, `github.com/octo-org/my.repo_1.git`, `www.github.com/octo-org/my.repo_1`, `octo-org/my.repo_1`, `  https://github.com/octo-org/my.repo_1/tree/main/packages  `;
    - rejected (null): every link in Review Focus 1, plus `""`, `owner/..`, `-owner/repo`, `owner-/repo`, `a--b/repo`, a 40-character owner, and `https://github.com/owner/repo?tab=x#y` (query and hash aren't allowed);
    - `isBranchName`: true for `main` and `feature/x-1`; false for `""`, `a..b`, `a b`, `/a`, `a/`, `a~1`, `a:b` and a 256-character name;
    - `isLockfilePath`: true for `package-lock.json` and `packages/web/package-lock.json`; false for `../package-lock.json`, `/package-lock.json`, `node_modules/x/package-lock.json` and `package.json`;
    - `isCommitSha`: a 40-hex string, and not 39 characters or uppercase.
  - **`github-api.test.ts`** (a fake `fetch` that records URLs and headers):
    - **Default branch:** `findLockfiles` with `branch: null` calls `/repos/o/r`, then `/repos/o/r/branches/main`, then `/repos/o/r/git/trees/<sha>?recursive=1`. It returns the lockfiles root first, sorted, without `node_modules/a/package-lock.json` or the tree entries of type `tree`.
    - **Truncated tree:** `truncated: true` gives `lockfiles: ["package-lock.json"]` when the root has one, and `[]` otherwise.
    - **Errors:** repo 404 gives `repo-not-found`; branch 404 gives `branch-not-found`; 403 with `x-ratelimit-remaining: 0` and `x-ratelimit-reset: 1767225600` gives `rate-limited` at that date; 429 gives `rate-limited`; 401 gives `unauthorized`; 500, a bad JSON shape and a thrown network error all give `unavailable`.
    - **Token header:** sent with a token; no `Authorization` header with `null`; every call has `X-GitHub-Api-Version: 2022-11-28` and `User-Agent: DepGuard`.
    - **Encoding:** the branch `feature/x` is URL-encoded as one segment.
    - **`readFile`:** asks for `/repos/o/r/contents/packages/web/package-lock.json?ref=<sha>` with the raw `Accept` header and returns the bytes; a 404 gives null; a 6 MB streamed body with no `Content-Length` throws `too-large`, and the fake shows the stream was cancelled before its end.
    - **`listRepos`:** calls `/user/repos?visibility=public&sort=pushed&per_page=100` and maps `full_name`, `default_branch`, `pushed_at` and `description`.
  - **`github-client.test.ts`:**
    - the connect `authorizeUrl` has `client_id`, `redirect_uri` ending in `/callback/connect`, the `state`, and no `scope`;
    - `connect` exchanges the code, reads `/user`, and returns `{ id: "42", login: "alice", token }`;
    - any failure gives `"failed"`;
    - `revoke` sends `DELETE https://api.github.com/applications/<id>/token` with Basic auth and `{ access_token }`, and a fake that throws doesn't make it throw.
- [ ] **Step 2: Run** `npx vitest run src/modules/github src/modules/auth/github-client.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`parseRepoLink`:** trim. Strip an optional `http(s)://` and an optional `www.`. Require the next text to be exactly `github.com/`, or (with no host) the whole input to be `owner/name`. Owner: `/^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/`. Name: `/^[A-Za-z0-9._-]{1,100}$/`, not `.` or `..`, with a trailing `.git` stripped. After `owner/name`, allow only `/`, or `/tree/…` or `/blob/…` followed by anything without `?` or `#`.
  - **`isBranchName`:** at most 255 characters; no whitespace, control characters, `..`, `~^:?*[\`, `@{`, or a leading or trailing `/` or `.`.
  - **`readFile`:** reads `response.body` with a reader, counts bytes, and cancels the reader and throws `too-large` past `maxFileBytes` (default `MAX_UPLOAD_BYTES`).
  - **Response shapes:** zod schemas for the repo, branch, tree, repo-list and user answers.
  - **`createGitHubConnect`:** shares the token-exchange code in `github-client.ts` with the sign-in client.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Hand over files:** `backend/src/modules/github backend/src/modules/auth/github-client*.ts`.

### Task 4: Shared file checks and the import routes

**Files:**
- Create: `backend/src/modules/scan-files/read-scan-files.ts`, `backend/src/modules/github/github-import.routes.ts`, `github-import.routes.test.ts`, `backend/src/modules/github/problem-answer.ts`
- Modify: `backend/src/modules/projects/projects.routes.ts` (upload uses `readScanFiles`), `backend/src/app.ts`, `backend/src/test/build-app.ts`, `backend/src/server.ts`

**Interfaces:**
- Consumes: `GitHubApi` and `GitHubApiError` (Task 3), `ConnectionStore` (Task 2), `parseRepoLink` and friends (Task 3).
- Produces:
```ts
// read-scan-files.ts: the upload's checks, moved here unchanged
export type ScanFile = { originalname: string; buffer: Buffer };
export type ScanFilesResult =
  | { ok: true; parsed: ParsedLockfile; warnings: ManifestWarning[] }
  | { ok: false; problems: FieldProblem[] };
export function readScanFiles(lockfile: ScanFile | undefined, manifest: ScanFile | undefined): ScanFilesResult;

// problem-answer.ts: GitHubProblem → status and body, using the exact copy
export function answerFor(problem: GitHubProblem, connected: boolean): { status: number; body: object };

// app.ts
export interface GitHubOptions {
  api: GitHubApi;
  /** Present only when connect is set up (client id, secret and token key). */
  connections?: ConnectionStore;
  connect?: GitHubConnect;
  /** Imports per user per hour. Default 30. */
  importLimit?: number;
}
// AppOptions gains: github: GitHubOptions
export function createGitHubImportRouter(
  options: { github: GitHubOptions; projects: ProjectsOptions },
  tokens: SessionTokens,
): Router; // mounted at /api/projects, before the projects router
```
- `buildTestApp`'s second argument gains `githubApi?: GitHubApi`, `connections?: ConnectionStore`, `connect?: GitHubConnect` and `importLimit?: number`. The default `api` is a fake that throws if called.

- [ ] **Step 1: Write the failing tests** in `github-import.routes.test.ts`, with a stub `GitHubApi`.
  - **`POST /api/projects/:id/github/lockfiles`:**
    - `{ repo: "https://github.com/o/r" }` gives 200 with the `LockfileList`, and the stub got `{owner:"o",name:"r"}`, a null branch and a null token;
    - with a saved connection, the stub gets that token;
    - a bad link gives 400 with field `repo` and the exact text;
    - a bad branch gives 400 with field `branch`;
    - an empty `lockfiles` gives 400 with "No package-lock.json…";
    - each `GitHubProblem` maps to its row in Global Constraints (`rate-limited` with `resetAt` 2026-01-01T00:00Z shows "until 00:00 UTC", with and without a connection);
    - `unauthorized` with a connection removes the connection and gives 409.
  - **`POST /api/projects/:id/github/scans`:**
    - `{ repo, branch: "main", commit: <40 hex>, path: "packages/web/package-lock.json" }` reads `packages/web/package-lock.json` and `packages/web/package.json`, then gives 202 with the upload's body shape;
    - `started` has the scan id, and the stored scan has `sourceFileName: "packages/web/package-lock.json"` and `source: { repo: "o/r", ref: "main", commit }`;
    - a missing `package.json` (null) still scans a v2 lockfile;
    - a v1 lockfile without `package.json` gives 400 with the upload's v1 message;
    - an invalid lockfile gives 400 with the upload's message for field `lockfile`;
    - `too-large` gives 413 "This file is over the 5 MB limit.";
    - a bad `commit` or `path` gives 400.
  - **Both routes:**
    - Bob's project and an unknown id give 404, and the stub was called 0 times;
    - signed out gives 401;
    - with `importLimit: 2`, the third call gives 429 with the exact text.
  - The existing upload tests in `project-scans.routes.test.ts` stay unchanged and must still pass after the refactor.
- [ ] **Step 2: Run** `npx vitest run src/modules/github src/modules/projects`. Expected: the new tests FAIL and the old ones pass.
- [ ] **Step 3: Implement.**
  - Move the check-and-parse block from the upload route into `readScanFiles`, and make the upload call it.
  - Write the router: `requireAuth`, then `requireOwner(ownership, "project", "projectId")`, then a per-user `rateLimit` keyed by `res.locals.userId` with a 1-hour window. Then validate the body with zod and the Task 3 validators, call the API inside `try`, and map `GitHubApiError` through `answerFor`. Other errors go to `next`.
  - The scan route: `readFile` the lockfile and `dirname(path)/package.json` (just `package.json` for the root), then `readScanFiles({originalname: path, buffer}, ...)`, then `store.addScan(..., { sourceFileName: path, ..., source })`, a 202, and `startScan`.
  - Wire it in `app.ts`. In `server.ts`, build `createGitHubApi()`, plus a `SecretBox`, `createPrismaConnectionStore` and `createGitHubConnect` only when all three env values are set.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 5: Hand over files:** `backend/src`.

### Task 5: Connect, disconnect, repo list and providers

**Files:**
- Create: `backend/src/modules/github/github-connection.routes.ts`, `github-connection.routes.test.ts`
- Modify: `backend/src/modules/auth/auth.routes.ts` (`/providers` adds `githubConnect`), `backend/src/app.ts`, `backend/src/modules/auth/github.routes.test.ts` (the providers answer)

**Interfaces:**
- Consumes: `GitHubOptions` (Task 4), `GitHubConnect` (Task 3), `ConnectionStore` (Task 2).
- Produces:
```ts
export function createGitHubConnectionRouters(
  options: { github: GitHubOptions; ownership: OwnershipStore; secureCookies: boolean },
  tokens: SessionTokens,
): { api: Router /* at /api/github */; callback: Router /* at /api/auth/github/callback/connect, mounted before the auth router */ };
```
- `AuthOptions` gains `githubConnect?: boolean`. `GET /api/auth/providers` answers `{ github, githubConnect }`.

- [ ] **Step 1: Write the failing tests.**
  - **Without connect set up:** `/api/github/connection`, `/api/github/connect`, `/api/github/repos`, `DELETE /api/github/connection` and the callback all give 404 `{ error: "Not found" }`; providers gives `githubConnect: false`.
  - **`GET /api/github/connection`:** gives `{ connected: false }`, then after a save, `{ connected: true, login: "alice" }`. The body never contains the token.
  - **`GET /api/github/connect?projectId=<alice's project>`:** 302 to the stub's `authorizeUrl`, setting `depguard_github_connect` with `Path=/api/auth/github/callback/connect`, `HttpOnly`, `SameSite=Lax` and `Max-Age=600`. With Bob's project id, or a non-UUID, the cookie carries an empty project id. Signed out gives 401.
  - **Callback, good state and code:**
    - the stub `connect` gives `{id:"42",login:"alice",token:"gho_x"}`;
    - the store holds it for Alice;
    - 302 to `/projects/<id>?github=connected`;
    - the cookie is cleared;
    - the `Location` header doesn't contain `gho_x`.
  - **Callback, other outcomes:**
    - `error=access_denied` gives `?github=cancelled`;
    - a stub `"failed"` gives `?github=failed`;
    - an empty project id gives `/projects?github=…`;
    - **Review Focus 5:** no session gives 302 `/sign-in`; no cookie, or a wrong state, gives `?github=failed`. In every one of these, nothing is saved and `connect` isn't called.
  - **`DELETE /api/github/connection`:** 204, the row is gone, and `revoke` got the token. A second DELETE still gives 204.
  - **`GET /api/github/repos`:** 409 `{ error: "Connect GitHub first" }` when not connected; 200 `{ repos }` from the stub with the token when connected; `unauthorized` removes the row and gives 409 with the expired text.
- [ ] **Step 2: Run** `npx vitest run src/modules/github src/modules/auth`. Expected: FAIL.
- [ ] **Step 3: Implement** the routers, following the 13.3 callback's pattern: `sameState`, a `try`/`catch` that ends in a redirect, and every path clearing the cookie. The project id in the cookie is used only when it is a UUID and `ownership` says Alice owns it at callback time. Mount both routers in `app.ts`, and pass `githubConnect` into the auth options.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 5: Hand over files:** `backend/src`.

### Task 6: Frontend, the PDF source line and the docs

**Files:**
- Create: `frontend/src/api/github.ts`, `frontend/src/api/github.test.ts`, `frontend/src/components/GitHubImport.tsx`, `frontend/src/pages/github-import.test.tsx`
- Modify: `frontend/src/api/projects.ts` (`source` on `ScanSummary` and the scan detail), `frontend/src/api/auth.ts` (`getProviders` adds `githubConnect`), `frontend/src/pages/ProjectPage.tsx` (tabs, `?github=` message, source line), `frontend/src/pages/ScanPage.tsx` (source line), `frontend/src/test/fake-server.ts` (GitHub routes)
- Modify (backend): `backend/src/modules/reports/report-content.ts` and `report-pdf.ts` (a `repoLine`), with tests in their existing test files
- Docs:
  - guide §10 (the `GitHubConnection` table and `Scan` columns), §15 (the 7 routes) and D49;
  - tracker 13.4;
  - wireframes README;
  - daily report 21 Dec;
  - `handoff.md`.

**Interfaces:**
- Produces (in `frontend/src/api/github.ts`):
```ts
export type GitHubResult<T> = { ok: true; value: T }
  | { ok: false; kind: 'invalid'; details: FieldError[] } | { ok: false; kind: 'signed-out' }
  | { ok: false; kind: 'not-found' } | { ok: false; kind: 'message'; text: string };
export function getConnection(f?: typeof fetch): Promise<GitHubResult<{ connected: false } | { connected: true; login: string }>>;
export function disconnectGitHub(f?: typeof fetch): Promise<GitHubResult<null>>;
export function listRepos(f?: typeof fetch): Promise<GitHubResult<RepoListItem[]>>;
export function findLockfiles(projectId: string, body: { repo: string; branch?: string }, f?: typeof fetch): Promise<GitHubResult<LockfileList>>;
export function startGitHubScan(projectId: string, body: { repo: string; branch: string; commit: string; path: string }, f?: typeof fetch): Promise<GitHubResult<{ scan: ScanSummary; warnings: ScanWarning[] }>>;
export function connectUrl(projectId: string): string; // /api/github/connect?projectId=…
```
- `kind: 'message'` carries the server's `error` text for 409, 413, 429 and 502, or "GitHub didn't answer. Try again." for a network error.
- `GitHubImport` takes the same props as `ScanUpload`, plus `providers: { githubConnect: boolean }`.
- `report-content.ts` gains `repoLine: string | null`, formatted `Source: github.com/o/r · main · abc1234 · packages/web/package-lock.json`.

- [ ] **Step 1: Write the failing tests.**
  - **API:**
    - each function's URL, method and body;
    - 429 and 502 give `message` with the server text;
    - a network error gives `message` "GitHub didn't answer. Try again.".
  - **Page** (`github-import.test.tsx`, with the fake server):
    - the tabs "Upload files" and "From GitHub" are there, with "Upload files" selected first;
    - paste a link, then "Find lockfiles", then the two lockfiles as radios with the root checked, then "Scan": the new scan is at the top of "Recent scans";
    - one lockfile gives no radios, just "Scan package-lock.json";
    - the server's 400 text shows under the link field;
    - a 429 message shows in the form alert;
    - not connected with connect on: a "Connect GitHub" link to `/api/github/connect?projectId=<id>`;
    - connect off: no such link;
    - connected: "Connected as @alice", a filter that narrows the repo list, and clicking a repo fills the link;
    - "Disconnect" removes the list;
    - `?github=connected` shows "GitHub connected." and the query is removed;
    - a GitHub scan in the list shows `o/r · main · abc1234`, with the short SHA linking to `https://github.com/o/r/commit/<sha>`.
  - **ScanPage:** the same source line for a GitHub scan, and none for an upload.
  - **Report:**
    - `reportContent` gives `repoLine` for a GitHub scan and null for an upload;
    - the PDF text contains the line (the existing PDF text-extraction test style).
- [ ] **Step 2: Run** `npx vitest run` in `frontend`, and the report tests in `backend`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The tabs are a `role="tablist"` with arrow-key switching.
  - `GitHubImport` follows `ScanUpload`'s card style and `FormAlert`.
  - On success it calls `onQueued(scan)`, the same as an upload.
  - Everything fits at 390 px.
- [ ] **Step 4: Run** the full backend and frontend suites, typecheck and lint (`npx tsc --noEmit`; `npx tsc -b && npm run lint` in `frontend`). Expected: all pass.
- [ ] **Step 5: Check in the browser** at 1280 px light and 390 px dark: the tabs, the paste flow against the fake server's answers, and no sideways scroll. Real GitHub calls wait for the weekly batch.
- [ ] **Step 6: Update the docs** listed above. Then run the review: one fresh reviewer over the whole 13.4 change, with fixes test-first.
- [ ] **Step 7: Hand over files:** `frontend/src backend/src docs`, and the final `git add` list for all of 13.1 to 13.4.
