# Security tests, 2026-12-25

Tracker 14.3, guide §13 and §14 ("Reliability"). Run them again with `npm run test:security` in `backend/` (about 4 seconds; needs the `depguard-db` container). They are also part of the normal test run and CI.

**Result: 91 of 91 pass, after eight weaknesses were found and fixed.** None of the eight gave anyone access to another person's data.

## What is tested

| Area | Tests | What is checked |
| --- | --- | --- |
| Ownership | 44 | All 23 routes that need a session answer 401 without one. The 14 routes with a project, scan or finding id give someone else exactly the same 404 as an id that doesn't exist, over HTTP on the real database, and nothing of the owner's changes. The same requests work for the owner. A new route that isn't on the list fails the test |
| Secrets | part of the rows above and below | No answer contains a password hash, a GitHub token or a key; an error's text never reaches the person; the log never holds the password that was sent |
| Error handling | 6 | Broken JSON, a body over 1 MB, an unknown text encoding and an address that can't be decoded are 4xx, not 500 |
| File validation and hostile text | 17 | Characters the database can't keep, names far longer than npm allows, `__proto__` as a package name, HTML in a name, an advisory record with a NUL character. On the real database |
| GitHub | 15 | Redirects to another host are never followed; the app's secret and a person's token never go to a redirect; only DepGuard's own pages can start "Connect GitHub" |
| OSV down | 9 | With a real local server that never answers, stalls halfway, sends a web page or cuts the connection: the scan ends as partial with every package unchecked, never as clean, and "Scan again" works once OSV is back |

Older tests already cover sign-in, sessions, sign-in limits, file size and type, malformed lockfiles, token encryption and formulas in the CSV export; they are not counted here.

## Weaknesses found and fixed

| # | Before | Now |
| --- | --- | --- |
| 1 | A sign-in request with broken JSON answered 500, and the server log showed the whole request, **password included** | 400, and nothing is logged |
| 2 | A request over 1 MB, an unknown text encoding and an address that can't be decoded answered 500 | 413, 415 and 400 |
| 3 | A NUL character in a name or description, or one in a lockfile or package.json, answered 500; so did half a character in a GitHub branch or path | 400 with a message for that field; nothing is queued |
| 4 | One package with a name or version of thousands of characters made the whole upload fail with 500 | That entry is listed as skipped ("malformed entry") and the rest is scanned |
| 5 | One advisory record with a NUL character would have failed the whole scan | Only the packages with that advisory count as unchecked, with the reason |
| 6 | Redirects from GitHub were followed to any host. For signing in and connecting, the OAuth app's secret would have gone along | Only redirects inside `https://api.github.com` (a renamed repository), at most 3; none for signing in, connecting and disconnecting |
| 7 | A link on another website could start "Connect GitHub" for a signed-in person | It goes to the projects page, with nothing started |
| 8 | With OSV not answering, a scan could stay "Scanning" for a very long time: about 110 minutes for 1,000 advisories (worked out from the time limits, not waited for) | DepGuard stops asking after 2 minutes for the packages and 2 for the advisories; the rest counts as unchecked |

## Can these tests fail?

- 31 of the 91 failed before the fixes, each for the expected reason.
- For the others, 19 bugs were planted one at a time in a copy of the code (for example: ownership that ignores the user, a password hash in the answer, no time limit on OSV). All 19 were caught.

## Also checked once, by hand

- No `.env`, key file, GitHub token or private key in the repository or its Git history.
- The frontend never inserts raw HTML and uses no environment values; it keeps only the theme choice in the browser's storage.

## Limits

- Written by the same person and tool that wrote the code; nobody else has reviewed it, and it isn't a penetration test.
- GitHub is a stand-in in these tests. The flow was also tried once by hand with the real GitHub on 25 Dec: connecting, the repo list and disconnecting work, after the return address was registered on GitHub.
- Found here and added later the same day: one person could start any number of scans; the limit is now 30 an hour (D56), with tests of its own in `scan-limit.routes.test.ts`.
- Known and not changed: a copied session token works until it expires, also after signing out (D13); sign-up says when an email is already used (D16).
