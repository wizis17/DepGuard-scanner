# 13.3 "Continue with GitHub" — short design

Approved 2026-12-19 (approach B). Tracker step 13.3 (optional; reopens D15), wireframe 2.

## Intent

A developer can use DepGuard without making another password: "Continue with GitHub" on the sign-in and sign-up pages. Phase 3 is then complete as the tracker lists it.

## Goals

- The button appears on both pages, above an "or" divider (wireframe 2). It signs in, or creates an account, through GitHub.
- An account made through GitHub uses its GitHub name and verified primary email, and has no password.
- After a GitHub sign-in, the person lands on their projects, the same as after a password sign-in.

## Non-goals

- Linking GitHub to an existing password account, either automatically or from Settings (approaches A and C).
- Repository access or any GitHub permission beyond reading the account and its emails.
- Adding a password to a GitHub account later, or unlinking.

## Anti-goals

- **A way into someone else's account.** When GitHub's verified email already belongs to a password account, the sign-in is refused.
- **A forged sign-in (login CSRF).** The callback checks a one-time `state` value that the start route set in a short-lived cookie.
- **Leaking the GitHub token or secret.** The access token is used once on the server and never stored or sent to the browser.

## Constraints

- **The OAuth app is the user's.** The student registers it on GitHub. `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` go in `.env` (with placeholders in `.env.example`, never committed). The callback URL is `http://localhost:5173/api/auth/github/callback`, which goes through Vite's `/api` proxy so the session cookie is set on the app's own origin.
- **The app runs without it.** When the two variables are missing, the button is hidden: `GET /api/auth/providers` answers `{ github: false }`. The GitHub routes then answer 404.
- **Migration.** `User.passwordHash` becomes nullable, and a new `User.githubId` is unique and nullable. Existing rows are unchanged.
- **Passwords.** A password sign-in to an account with no password gets the usual "wrong email or password" (D16), after the same dummy-hash check, so timing doesn't reveal it. Registering with an email that is already taken stays 409.
- **No new dependency.** GitHub is called with `fetch`. Tests use a fake GitHub, so they need no OAuth app and no network.
- **Rate limiting.** The callback shares the sign-in limiter's budget: 10 failed sign-ins per 15 minutes per IP (D17).

## Approaches (for the existing-email case)

| | Approach | Trade-off |
|---|---|---|
| A | Link automatically when GitHub's email is verified | Convenient, but anyone controlling a GitHub account with that verified email gets in |
| **B** | **Refuse, with a clear message (picked)** | Simplest, and no new way to take over an account |
| C | Link only while signed in, from Settings | Safest, but more UI |

## The design

**Routes** (under `/api/auth`):
- **`GET /github`:** sets a random `state` in an httpOnly, `SameSite=Lax` cookie for 10 minutes, then redirects to `https://github.com/login/oauth/authorize` with `client_id`, `redirect_uri`, `scope=read:user user:email` and `state`.
- **`GET /github/callback`:**
  1. Checks that `state` matches the cookie, then clears the cookie.
  2. Exchanges `code` for a token at `https://github.com/login/oauth/access_token`.
  3. Reads `GET https://api.github.com/user` (id, name, login) and `GET https://api.github.com/user/emails`, taking the primary email that is also verified.
  4. Decides:
     - **Known `githubId`:** signs in.
     - **Unknown id, and the email is not registered:** creates the account (name is the GitHub name or login), then signs in.
     - **Unknown id, and the email belongs to an account:** refused, with `existing-account`.
     - **Anything else** (cancelled on GitHub, bad or missing state, GitHub error, no verified email): the matching reason.
  5. On success it redirects to `/projects`. Otherwise it redirects to `/sign-in?github=<reason>`.
- **`GET /providers`:** answers `{ github: boolean }`.

**Frontend:**
- **The button:** sign-in and sign-up show "Continue with GitHub" with the GitHub mark, then an "or" divider. It is a plain link to `/api/auth/github`, shown only when `/providers` says so.
- **Messages** on sign-in for `?github=`:

  | Reason | Message |
  |---|---|
  | `existing-account` | "An account with this email already exists. Sign in with your password." |
  | `no-email` | "Your GitHub account has no verified email. Add one on GitHub, or sign up with a password." |
  | `cancelled` | "GitHub sign-in was cancelled." |
  | anything else | "GitHub sign-in didn't work. Try again." |

**Docs:**
- **Decisions:** new D48 reopens D15 (approach B, the state check, the token never stored); D15 is marked reopened.
- **Guide:** §10 `User` row and §15 rows.
- **Other:** tracker 13.3, wireframes README rows 2 and the open decision, and the daily report. `.env.example` gets the two variables.

## Left to the builder

- Exact page styles, within the style guide.
- How the fake GitHub is injected (for example a `fetch` passed to the auth router).
