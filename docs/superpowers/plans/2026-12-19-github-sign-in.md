# 13.3 "Continue with GitHub" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person can sign in or sign up with GitHub; an email that already has a password account is refused (approach B).

**Architecture:** A small GitHub client wraps GitHub's OAuth endpoints with an injectable `fetch`. The auth router gets three routes (`/providers`, `/github`, `/github/callback`) that use it, with a one-time `state` cookie against login CSRF. The user model makes the password optional and adds `githubId`. The sign-in and sign-up pages show the button when the backend says GitHub is set up.

**Tech Stack:** Express 5 + Prisma 7 + TypeScript + Vitest (backend), React 19 + Testing Library (frontend). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-19-github-sign-in-design.md`

## Global Constraints

- **Git:** the user commits. Each task ends by handing over its `git add` list, not by committing.
- **Migration:** named `user_github_sign_in`. `users.passwordHash` becomes nullable, and `users.githubId` is added as TEXT, nullable and unique. Create it with `npx prisma migrate dev --create-only --name user_github_sign_in`, read the SQL (it must only drop NOT NULL and add the column and its unique index), then apply it with `npx prisma migrate dev` and to the test database with `npm run db:test:prepare`.
- **Environment:** `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are optional, but set together or not at all. `GITHUB_CALLBACK_URL` defaults to `http://localhost:5173/api/auth/github/callback`. All three get placeholders in `.env.example`; `.env` itself is never touched.
- **GitHub endpoints:**
  - authorize: `https://github.com/login/oauth/authorize`, with `client_id`, `redirect_uri`, `scope=read:user user:email` and `state`;
  - token: `POST https://github.com/login/oauth/access_token`, with `Accept: application/json`;
  - account: `GET https://api.github.com/user` and `GET https://api.github.com/user/emails`, with `Authorization: Bearer <token>`, `Accept: application/vnd.github+json` and `User-Agent: DepGuard`.
- **State cookie:** named `depguard_github_state`. It holds 32 random bytes in base64url, is httpOnly with `SameSite=Lax`, is Secure when `secureCookies` is on, uses `path=/api/auth/github` and lasts 10 minutes. Every callback outcome clears it.
- **Callback result:**
  - success redirects (302) to `/projects`;
  - otherwise it redirects to `/sign-in?github=<reason>`, with reason one of `cancelled`, `failed`, `no-email`, `existing-account` or `rate-limited`.
- **Rate limit:** the callback and `POST /login` share one limiter instance (10 failures per IP per 15 minutes). A GitHub failure counts as a failure (set `res.locals.signInFailed = true`, read by `requestWasSuccessful`). When the limit is hit, the callback redirects with `rate-limited` and `/login` keeps its 429 JSON.
- **Without GitHub configured:**
  - `GET /api/auth/providers` answers `{ github: false }`;
  - `/github` and `/github/callback` answer 404 `{ error: "Not found" }`;
  - the button is not shown.
- **Accounts without a password:** a password sign-in to one gets 401 `Incorrect email or password` after verifying against the dummy hash (D16).
- **No leaks:** the GitHub access token and client secret never appear in a response, a redirect URL or a log line.
- **Exact copy:**

  | Item | Text |
  | --- | --- |
  | Button | `Continue with GitHub` |
  | Divider | `or` |
  | `existing-account` | "An account with this email already exists. Sign in with your password." |
  | `no-email` | "Your GitHub account has no verified email. Add one on GitHub, or sign up with a password." |
  | `cancelled` | "GitHub sign-in was cancelled." |
  | `rate-limited` | "Too many sign-in attempts. Try again in 15 minutes." |
  | `failed` or any other value | "GitHub sign-in didn't work. Try again." |

## Review Focus

1. **Login CSRF.** A callback with no state cookie, a different state, or no `state` parameter is refused (`failed`), and creates no session and no user. Pinned in Task 3.
2. **Email letter case.** A GitHub email such as `Alice@Example.com` matches the password account `alice@example.com`, so it is refused (`existing-account`) and no second account is made. Pinned in Task 3.
3. **Returning user with a changed email.** A known `githubId` signs into its own account even if the GitHub email now belongs to someone else. Pinned in Task 3.
4. **Unverified primary email.** A primary email that isn't verified gives `no-email`, even when a verified secondary email exists. Pinned in Task 2.
5. **Password form on a GitHub-only account.** It gets the same 401 as a wrong password, and the account keeps working with GitHub. Pinned in Task 1.

---

### Task 1: Optional password and `githubId` in the user model

**Files:**
- Modify: `backend/prisma/schema.prisma`; create the migration `backend/prisma/migrations/<timestamp>_user_github_sign_in/migration.sql` (generated)
- Modify: `backend/src/modules/auth/user-store.ts`, `prisma-user-store.ts`, `backend/src/test/memory-user-store.ts`, `backend/src/modules/auth/auth.routes.ts` (the `/login` null-password case)
- Test: `backend/src/modules/auth/auth.routes.test.ts`, new `backend/src/modules/auth/prisma-user-store.db.test.ts`

**Interfaces:**
- Produces (in `user-store.ts`):
```ts
export interface StoredUser extends PublicUser { passwordHash: string | null }
export interface NewUser { name: string; email: string; passwordHash: string | null; githubId?: string | null }
// on UserStore:
findByGitHubId(githubId: string): Promise<PublicUser | null>;
```
- `createMemoryUserStore()` keeps its shape. Its `users` map entries get `githubId: string | null`.

- [ ] **Step 1: Write the failing tests.**
  - **Route test:** "gives the same 401 to the password form for an account made with GitHub". Create a user directly in the memory store with `passwordHash: null` and `githubId: "1"`; then `POST /login` with any password gives 401 `{ error: "Incorrect email or password" }`.
  - **DB test (on the real database):**
    - creating `{ passwordHash: null, githubId: "gh-<tag>" }` works;
    - `findByGitHubId("gh-<tag>")` returns that user's public fields, with no hash;
    - `findByGitHubId("missing")` is `null`;
    - a second user with the same `githubId` is rejected;
    - `findByEmail` returns `passwordHash: null`.
- [ ] **Step 2: Run** `npx vitest run src/modules/auth`. Expected: FAIL (the types or `findByGitHubId` are missing, or the route returns 500).
- [ ] **Step 3: Change the schema, then create, read and apply the migration** (Global Constraints). Then run `npx prisma generate`.
- [ ] **Step 4: Implement** both stores and the `/login` change: verify against `stored?.passwordHash ?? dummyHash`, and reject when the stored hash is `null`.
- [ ] **Step 5: Run** `npx vitest run src/modules/auth` and `npx tsc --noEmit`. Expected: all pass with the DB up.
- [ ] **Step 6: Hand over:** `git add backend/prisma backend/src/modules/auth backend/src/test` (leaving out `migration_lock.toml` if it changed).

### Task 2: GitHub client

**Files:**
- Create: `backend/src/modules/auth/github-client.ts`
- Test: `backend/src/modules/auth/github-client.test.ts`

**Interfaces:**
- Produces:
```ts
export interface GitHubAccount { id: string; name: string; email: string | null }
export interface GitHubSignIn {
  /** The GitHub page to send the browser to. */
  authorizeUrl(state: string): string;
  /** Exchanges the callback's code and reads the account; "failed" on any GitHub or network error. */
  account(code: string): Promise<GitHubAccount | "failed">;
}
export function createGitHubClient(options: { clientId: string; clientSecret: string; callbackUrl: string; fetch?: typeof fetch }): GitHubSignIn;
```
- **Rules:**
  - `id` is GitHub's numeric id as a string.
  - `name` is `name`, or `login` when `name` is empty or null.
  - `email` is the entry with `primary && verified`, lowercased and trimmed, or `null`.

- [ ] **Step 1: Write the failing tests** with a fake `fetch` that records calls and answers by URL:
  - **`authorizeUrl("s1")`:** the URL has the authorize host and path, the `client_id`, `redirect_uri` (the callback URL), `scope` of `read:user user:email` and `state` of `s1`.
  - **The token call:**
    - it is a POST to the token URL with `Accept: application/json` and a body holding `client_id`, `client_secret`, `code` and `redirect_uri`;
    - the user and email calls send `Authorization: Bearer tok`, `User-Agent: DepGuard` and the GitHub Accept header.
  - **A full account:** `{ id: 42, login: "octo", name: "Octo Cat" }` with emails `[{ email: "Octo@Example.com", primary: true, verified: true }]` gives `{ id: "42", name: "Octo Cat", email: "octo@example.com" }`.
  - **No name:** `name: null` gives `name: "octo"`.
  - **Unverified primary:** a primary that is not verified, plus a verified secondary, gives `email: null`.
  - **Failures:** each of these gives `"failed"`, and no call after it is made:
    - the token answer is `{ error: "bad_verification_code" }`;
    - the token call answers non-200;
    - `/user` answers 401;
    - `fetch` throws.
  - **Nothing secret in the result:** the returned object never contains `"tok"` or the client secret (check its JSON).
- [ ] **Step 2: Run** `npx vitest run src/modules/auth/github-client.test.ts`. Expected: FAIL, the module is not found.
- [ ] **Step 3: Implement** `createGitHubClient`. Every call goes through try/catch, and any non-OK answer or bad shape gives `"failed"`. Parse with zod, which is already a dependency.
- [ ] **Step 4: Run the same command.** Expected: all pass.
- [ ] **Step 5: Hand over:** `git add backend/src/modules/auth`.

### Task 3: GitHub routes, config and wiring

**Files:**
- Modify: `backend/src/modules/auth/auth.routes.ts` (`AuthOptions.github?: GitHubSignIn`, the three routes and the shared limiter), `backend/src/config/env.ts`, `backend/src/server.ts`, `backend/.env.example`, `backend/src/test/build-app.ts` (an optional `github` passed through)
- Test: `backend/src/modules/auth/github.routes.test.ts`

**Interfaces:**
- Consumes: `UserStore.findByGitHubId` and `NewUser.githubId` (Task 1); `GitHubSignIn` (Task 2).
- `buildTestApp(overrides, { reportLimit, github })`: `github` is a `GitHubSignIn` placed into `auth.github`.
- A test helper builds a fake: `fakeGitHub(account: GitHubAccount | "failed")` with `authorizeUrl: (s) => "https://github.test/authorize?state=" + s`.

- [ ] **Step 1: Write the failing tests.** For the "start" step, `GET /api/auth/github` returns 302 to the fake authorize URL and sets `depguard_github_state` (read its value from Set-Cookie); then call the callback with `?code=c&state=<value>` and the cookie.
  - **Not configured:**
    - `/providers` gives `{ github: false }`;
    - `/github` and `/github/callback` give 404.
  - **Configured:** `/providers` gives `{ github: true }`.
  - **Start:** the state cookie has HttpOnly, `SameSite=Lax`, `Path=/api/auth/github` and `Max-Age=600`, and the redirect's `state` equals the cookie value.
  - **New user:** the callback redirects to `/projects` with a session cookie, the user is stored with `githubId: "42"` and `passwordHash: null`, and `GET /me` with that cookie returns them.
  - **Returning user:** with the same `githubId` but a different GitHub email that belongs to another account, the person is signed into their own account (Review Focus 3).
  - **Existing password account:** a GitHub email `Alice@Example.com` when the password account `alice@example.com` exists redirects to `/sign-in?github=existing-account`, sets no session, and stores no new user (Review Focus 2).
  - **Login CSRF:** these each give `/sign-in?github=failed`, with no session and no user (Review Focus 1):
    - no state cookie;
    - a mismatched state;
    - a missing `state` parameter;
    - a missing `code`.
  - **Cancelled:** `?error=access_denied&state=<value>` gives `cancelled`.
  - **No email:** an account with `email: null` gives `no-email`.
  - **GitHub error:** the fake answering `"failed"` gives `failed`.
  - **State cookie cleared:** after any callback, the state cookie is cleared (Set-Cookie has an expired `depguard_github_state`).
  - **Shared limit:** with `loginLimit: 2`, two failed GitHub callbacks followed by a password sign-in gives 429. In the other order, after two failed password sign-ins, a callback redirects to `rate-limited`.
- [ ] **Step 2: Run** `npx vitest run src/modules/auth/github.routes.test.ts`. Expected: FAIL (404 for every route).
- [ ] **Step 3: Implement the routes and the shared limiter.** The limiter gets `requestWasSuccessful: (_req, res) => res.statusCode < 400 && !res.locals.signInFailed`, and a `handler` that redirects for the callback path and sends the 429 JSON otherwise. Then do the env schema (both or neither: a refine with the message `Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET together`), the server wiring (`createGitHubClient` only when both are set) and `.env.example`.
- [ ] **Step 4: Run** the full backend suite `npx vitest run`, then `npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 5: Hand over:** `git add backend/src backend/.env.example`.

### Task 4: The button and messages

**Files:**
- Modify: `frontend/src/api/auth.ts` (`getProviders`), `frontend/src/pages/SignInPage.tsx`, `frontend/src/pages/SignUpPage.tsx`, `frontend/src/test/fake-server.ts` (default `GET /api/auth/providers`: `{ github: false }`)
- Create: `frontend/src/components/GitHubButton.tsx`
- Test: `frontend/src/pages/github-sign-in.test.tsx` (new), `frontend/src/api/auth.test.ts`

**Interfaces:**
- Produces: `getProviders(fetchImpl?: typeof fetch): Promise<{ github: boolean }>`. Any failure gives `{ github: false }`.
- `GitHubButton` renders nothing until it knows, nothing when GitHub is off, and otherwise:
  - a link to `/api/auth/github` (a plain `<a>`, so the browser leaves the app) reading "Continue with GitHub", with the GitHub mark as a hidden SVG;
  - then a divider with "or".

- [ ] **Step 1: Write the failing tests.**
  - **Shown:** with the fake server overriding `GET /api/auth/providers` to `{ github: true }`, both pages show the link "Continue with GitHub" with `href="/api/auth/github"`, and the text "or".
  - **Hidden:** with the default `{ github: false }`, neither page shows the link.
  - **Messages:** `/sign-in?github=existing-account`, `no-email`, `cancelled`, `rate-limited`, `failed` and `weird` each show their exact message in a `FormAlert`; `/sign-in` alone shows none.
  - **`getProviders`:** `{ github: true }` passes through; a 500 or a network error gives `{ github: false }`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/pages/github-sign-in.test.tsx src/api/auth.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc -b`, `npx oxlint`. Expected: all pass and clean. Then look at the sign-in and sign-up pages in the browser (signed out, in a new window), dark and light, desktop and 390 px.
- [ ] **Step 5: Hand over:** `git add frontend/src`.

### Task 5: Docs

**Files:**
- Modify:
  - `docs/project_20_dependency_vulnerability_dashboard_guide.md`:
    - §10: the `User` row gets `githubId` and an optional password;
    - §15: rows for `/api/auth/providers`, `/api/auth/github` and `/api/auth/github/callback`;
    - D15 is marked "reopened in D48";
    - new D48: approach B, the state cookie, the token never stored, the shared limit, and hidden when not configured.
  - `docs/Project 20 Progress Tracker.md`: tick 13.3 with evidence.
  - `docs/wireframes/README.md`: row 2 and the open decision "Continue with GitHub".
  - `docs/reports/daily/P20-Daily-2026-12-19.md`: 13.3, the migration, and the user's step of creating the OAuth app.
  - `handoff.md`.
- [ ] **Step 1: Write the docs** from real test counts.
- [ ] **Step 2: Hand over** the single `git add` list for 13.1, 13.2 and 13.3 together, with the commit message `feat: suggested fix, CSV/PDF report export and GitHub sign-in (steps 13.1–13.3, D46–D48)` and no attribution lines. Add the user's own step: create the GitHub OAuth app with callback `http://localhost:5173/api/auth/github/callback` and put its id and secret in `backend/.env`.
