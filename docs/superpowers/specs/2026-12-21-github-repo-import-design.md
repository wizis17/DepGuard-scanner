# 13.4 Scan a GitHub repository — design

Approved 2026-12-21 (approach A, plus a "paste a link" option for every account). Tracker step 13.4 (optional, after 13.3). New decision D49. Branch `feature/13-remediation`: one PR covers 13.1 to 13.4.

## Intent

Today a scan starts only when the developer finds `package.json` and `package-lock.json` on their disk and uploads them. This step lets them start a scan from a GitHub repository instead:

- **Any account,** including one made with a name, email and password, can paste a public repo link (for example `https://github.com/owner/repo`), and DepGuard scans that repo's npm files.
- **An account that has connected GitHub** also gets a list of its own public repos to pick from, instead of typing the link.

The scanner, matcher, results, history and reports stay as they are. Only the way the two files arrive is new.

## Goals

- On the project page, the scan area offers "Upload files" (as today) and "From GitHub".
- **From GitHub, paste a link:** a link field and an optional branch field. "Find lockfiles" shows the `package-lock.json` files in that branch. With one, it is picked; with several (a monorepo), the person picks one. "Scan" starts a normal scan. This works for every signed-in account, and even when no GitHub OAuth app is set up.
- **From GitHub, your repos:** when the account has connected GitHub, a list of its public repos (most recently pushed first, with a filter box) fills the link field when one is clicked.
- **Connect and disconnect:** "Connect GitHub" sends the person to GitHub once to approve DepGuard. "Disconnect" deletes the stored token. It shows "Connected as @login".
- **The scan remembers where it came from:** the repo, branch, commit and lockfile path are saved with the scan. They are shown in the project's scan list, on the scan page and in the PDF header.
- **The same file rules as an upload:** each file up to 5 MB, the same JSON and lockfile checks, the same messages, and the same v1-needs-`package.json` rule (`checkScanFile`). The files are never stored, only the packages read from them (tracker 7.1).

## Non-goals

- Private repositories. They need GitHub's `repo` permission ("full control of private repositories"). This can come later.
- Scans that start by themselves: webhooks, schedules, a scan on every push.
- Opening pull requests or changing anything in the repo.
- A GitHub App, organisation installs, or GitLab and Bitbucket.
- Signing in with a connected GitHub account. Connecting is for reading repos only, and the 13.3 rule stands: GitHub is never linked to a password account as a way in.
- "Scan again" fetching the newest commit. It keeps D39's behaviour and re-checks the saved packages. To scan the newest commit, the person imports again.
- More than 100 repos in the list (no paging). Any other public repo can still be pasted.

## Anti-goals

- **A way to make DepGuard fetch any web address (SSRF).** The server only ever calls `https://api.github.com`, and builds every path from parts that pass strict patterns. A pasted link is never fetched as given.
- **Leaking the GitHub token.** It is stored encrypted, never sent to the browser, never put in a URL or a log line, and never returned by any route.
- **A new way into an account.** Connecting GitHub doesn't set `githubId` and can't be used to sign in.
- **Using up GitHub's shared limit for everyone.** Without a token, GitHub allows 60 requests an hour for the whole server. A per-user limit stops one person from spending it all.

## Constraints

- **Permission:** connecting asks GitHub for no scope at all ("read-only access to public information"). That is enough to list the person's public repos and to read public files, with 5,000 requests an hour for that token.
- **One OAuth app.** The connect flow uses the 13.3 app. GitHub accepts a `redirect_uri` that is a subfolder of the registered callback, so connect returns to `GITHUB_CALLBACK_URL + "/connect"` (by default `http://localhost:5173/api/auth/github/callback/connect`). Nothing new has to be registered on GitHub.
- **Encryption key:** a new `GITHUB_TOKEN_KEY` in `.env` (32 random bytes, base64), with a placeholder and the command to make one in `.env.example`. The token is encrypted with AES-256-GCM and a fresh 12-byte IV each time, using Node's `crypto`. No new dependency.
- **When things are set up:**
  - **Paste a link:** always available. It needs no OAuth app and no key.
  - **Connect GitHub and your repos:** only when `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `GITHUB_TOKEN_KEY` are all set. Otherwise the button is hidden and those routes answer 404.
  - **The key:** it may be set alone. When it's set, it must decode to 32 bytes, or the server refuses to start.
- **Migration** `github_repo_import`:
  - a new table `github_connections`: `userId` (unique, cascade on user delete), `githubUserId`, `login`, `tokenCiphertext`, `connectedAt`;
  - three new nullable columns on `scans`: `sourceRepo` (`owner/name`), `sourceRef` (the branch) and `sourceCommit` (the full SHA). Upload scans keep them null. `sourceFileName` holds the lockfile's path in the repo (for example `packages/web/package-lock.json`).
- **Tests** use a fake GitHub (injected `fetch`), the same as 13.3. No test needs the network or an OAuth app.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A** | **"Connect GitHub" for any account, with the token kept encrypted; pick from your public repos (picked)** | Works for password accounts too and keeps sign-in separate. Costs one table and an encryption key |
| B | Paste a public repo link, no connection | Simplest, with no stored token. But there's no "my repos" list, and the server shares GitHub's 60 requests an hour |
| C | Keep the token from "Continue with GitHub" and use it for repos | Only GitHub-made accounts get it, and it mixes sign-in with repo access |

The user picked **A, with B's "paste a link" added for every account**, so someone who signed up with an email and password can paste a repo link without connecting anything. When the account is connected, the paste-a-link requests use its token too.

## The design

### GitHub calls (all to `https://api.github.com`)

Headers on every call: `Accept: application/vnd.github+json`, `User-Agent: DepGuard`, `X-GitHub-Api-Version: 2022-11-28`, and `Authorization: Bearer <token>` when the account is connected. Each call gives up after 10 s.

| Purpose | Call |
|---|---|
| Repo and its default branch | `GET /repos/{owner}/{repo}` |
| The branch's commit | `GET /repos/{owner}/{repo}/branches/{branch}` → `commit.sha` |
| Find lockfiles | `GET /repos/{owner}/{repo}/git/trees/{commitSha}?recursive=1` → every blob path ending in `package-lock.json`, outside any `node_modules` folder, sorted with the root first. When GitHub says the tree is `truncated`, only the root is offered, with a note |
| Read a file | `GET /repos/{owner}/{repo}/contents/{path}?ref={commitSha}` with `Accept: application/vnd.github.raw+json`. The body is read with a 5 MB cap, and a larger file stops with the upload's "over the 5 MB limit" message |
| Your repos | `GET /user/repos?visibility=public&sort=pushed&per_page=100` |
| The connected account | `GET /user` → `id`, `login` |
| Disconnect | best effort: `DELETE /applications/{client_id}/token` with the app's Basic auth, so the grant also disappears from the person's GitHub settings. A failure here doesn't stop the disconnect |

An import is five calls: repo, branch, tree, lockfile and `package.json`.

### Reading a pasted link

Accepted forms: `https://github.com/owner/repo`, the same without `https://`, with `www.`, with a trailing `/` or `.git`, and `owner/repo` on its own. A link with `/tree/...` or `/blob/...` after the repo keeps only `owner/repo`, and the branch comes from the branch field.

- **Owner:** 1 to 39 letters, digits or single hyphens, not starting or ending with a hyphen.
- **Repo:** 1 to 100 of `A–Z a–z 0–9 . _ -`, not `.` or `..`.
- **Host:** only `github.com` or `www.github.com`, with `http` or `https`.
- **Anything else:** 400 "Paste a GitHub repository link, like https://github.com/owner/repo."
- **Branch (optional):** up to 255 characters, no spaces, control characters, `..` or `~^:?*[\`, and not starting or ending with `/`. Empty means the default branch.
- **Lockfile path** (sent back with "Scan"): must end in `package-lock.json`, have no `..` segment, no leading `/` and no `node_modules` segment. Each segment is URL-encoded when the call is built.
- **Commit** (sent back with "Scan"): exactly 40 hex characters.

**One GitHub account, several DepGuard accounts:** allowed. Connecting only grants reading public data, so there is no unique rule on `githubUserId`. Each DepGuard account has at most one connection, and connecting again replaces it.

### Routes

All need a session. The project routes also check ownership first, as today.

| Method | Path | What it does | Answers |
|---|---|---|---|
| GET | `/api/auth/providers` | Now `{ github, githubConnect }` | 200 |
| GET | `/api/github/connection` | `{ connected: false }` or `{ connected: true, login }` | 200; 404 when connect isn't set up |
| GET | `/api/github/connect?projectId=` | Sets a one-time state cookie, then redirects to GitHub's authorize page with no scope and the `/connect` callback | 302; 404 when not set up |
| GET | `/api/auth/github/callback/connect` | Checks the state, exchanges the code, reads `/user`, saves (or replaces) the encrypted token, then redirects to `/projects/:projectId?github=connected`. Otherwise `?github=cancelled` or `?github=failed` (to `/projects` when the project id is missing or unknown) | 302 |
| DELETE | `/api/github/connection` | Deletes the row and revokes the token (best effort) | 204 |
| GET | `/api/github/repos` | Up to 100 public repos: `{ repos: [{ fullName, defaultBranch, pushedAt, description }] }` | 200; 409 `{ error: "Connect GitHub first" }` |
| POST | `/api/projects/:projectId/github/lockfiles` | Body `{ repo, branch? }`. Answer `{ repo: "owner/name", branch, commit, lockfiles: ["package-lock.json", "packages/web/package-lock.json"], truncated }` | 200; 400 bad link or no lockfile; 404 project; 502 or 429 from GitHub (below) |
| POST | `/api/projects/:projectId/github/scans` | Body `{ repo, branch, commit, path }`. Fetches the lockfile and the `package.json` beside it (a missing `package.json` is fine), runs the upload's checks, saves the scan with its source and starts it | 202 with the same body as an upload; 400 the upload's file messages; 404; 429; 502 |

**The connect state cookie:** `depguard_github_connect`. It holds the random state and the project id, is httpOnly with `SameSite=Lax`, is Secure when `secureCookies` is on, uses `path=/api/auth/github/callback/connect` and lasts 10 minutes. Every outcome clears it. The callback also needs the session cookie, which the browser sends because the return from GitHub is a top-level GET. A callback without a session redirects to `/sign-in`.

**Errors from GitHub, as the person sees them:**

| GitHub answer | DepGuard answer and message |
|---|---|
| 404 on the repo | 400 "We couldn't find that repository. It may be private: DepGuard reads public repositories only." |
| 404 on the branch | 400 "That branch doesn't exist in this repository." |
| No `package-lock.json` in the tree | 400 "No package-lock.json in this branch. DepGuard scans npm projects that commit their lockfile." |
| 403 or 429 with `x-ratelimit-remaining: 0` | 429 "GitHub's request limit is used up until HH:MM." Without a connection it adds: "Connect GitHub to get your own limit." |
| 401 with a stored token (revoked on GitHub) | The connection is deleted, then 409 "Your GitHub connection has expired. Connect again." |
| Anything else, a timeout or a bad shape | 502 "GitHub didn't answer. Try again." |

**DepGuard's own limit** (changed after the final review, 2026-12-21: 30 for everyone let one person without a connection spend GitHub's shared 60 an hour): per user per hour across the two project routes, 30 requests with a connection and 10 without, counted only once the request passed its checks (429 "Too many GitHub imports. Try again later."), with the same limiter style as the report route.

### Saving the scan

`NewScan` gets an optional `source: { repo, ref, commit }`. Both stores save it in the three new columns. `ScanSummary` and the scan detail return `sourceRepo`, `sourceRef` and `sourceCommit`, with null for upload scans.

### Frontend

The project page's scan area becomes two tabs: **Upload files** (today's `ScanUpload`, unchanged) and **From GitHub** (new `GitHubImport`):

```
[ Upload files ]  [ From GitHub ]

  Your repos  ·  Connected as @alice  ·  Disconnect       (when connected)
  [ filter…                      ]
  alice/shop-api        pushed 2 days ago
  alice/blog            pushed 3 weeks ago

  Repository link
  [ https://github.com/owner/repo           ]
  Branch (optional)
  [ main                                    ]
  [ Find lockfiles ]

  ( ) package-lock.json
  ( ) packages/web/package-lock.json
  [ Scan ]

  Connect GitHub to pick from your own repos.               (when not connected and set up)
```

- After "Scan", it behaves exactly like an upload: the new scan appears in the list and is followed until it finishes.
- `?github=connected` shows "GitHub connected." once. `cancelled` and `failed` show their messages, and the query is then removed.
- The scan list and the scan page show `owner/name · branch · abc1234 · path` for a GitHub scan, with the short commit SHA linking to the commit on github.com. The PDF header adds one "Source" line.
- Everything must fit at 390 px wide, in light and dark.

## Left to the builder

- File and component names, the encryption helper's name (for example `secret-box.ts`), and how the GitHub client is split between sign-in and repos.
- The exact wording of small labels that aren't listed above.
- Whether the repo list loads when the tab opens or when the person clicks into the filter.

## Review focus

1. **SSRF and path building:** no input reaches a URL without passing its pattern, and the host is fixed.
2. **The token:** encrypted at rest, decrypted only inside the GitHub client, and never in an answer, a redirect or a log.
3. **Connect CSRF:** a callback with a missing or wrong state, or no session, stores nothing.
4. **The 5 MB cap** holds while reading GitHub's answer, not after it is all in memory.
5. **Ownership:** someone else's project gets 404 before any GitHub call is made.
