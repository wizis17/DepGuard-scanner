# DepGuard Scanner

A web-based software dependency vulnerability detection and risk assessment platform.

DepGuard lets a developer upload a Node.js project's `package.json` and `package-lock.json`, identifies every direct and transitive dependency with its exact version, checks them against the [OSV](https://osv.dev) vulnerability database, and presents prioritized findings with severity, affected ranges, and fixed versions.

> DepGuard detects **known, published** vulnerabilities. It is not a penetration-testing tool and cannot guarantee that a project is secure.

## MVP scope

- User registration and login
- Create and manage scan projects
- Upload `package.json` and `package-lock.json`
- Parse dependencies (names and exact installed versions)
- Query OSV and match advisories to installed versions
- Dashboard and detailed finding pages
- Scan history and fixed-version information
- Export a basic report (PDF or CSV)
- Evaluation against a controlled test set of vulnerable and patched dependencies

Future work (after the MVP): Python and Maven support, GitHub repository scanning, scheduled monitoring, and additional advisory sources.

## Tech stack

| Layer    | Technology                  |
| -------- | --------------------------- |
| Frontend | React 19 + TypeScript + Vite + Tailwind CSS 4 |
| Backend  | Node.js + Express + TypeScript |
| Database | PostgreSQL + Prisma ORM     |
| Advisory | OSV API                     |

## Repository layout

```
docs/               Project guide, progress tracker, report templates, wireframes, reports
docker-compose.yml  Local PostgreSQL for development
backend/            Express + TypeScript REST API, Prisma schema and migrations, lockfile parser
frontend/           React + TypeScript + Tailwind web app (see frontend/README.md)
test-fixtures/      Real lockfiles used by the parser tests (more cases added for evaluation)
```

## Local development

Requirements: Node.js 24.7+ (the backend uses the built-in argon2), Docker Desktop (running).

### 1. Start the database (Docker)

```bash
docker compose up -d --wait db   # starts PostgreSQL 18, waits until healthy
docker compose ps                # STATUS should say "healthy"
```

The container listens on **localhost:5433** (not 5432, so it does not clash with a locally
installed PostgreSQL). Default dev credentials, set in `docker-compose.yml`:

| Setting  | Value                   |
| -------- | ----------------------- |
| Host     | `localhost`             |
| Port     | `5433`                  |
| User     | `depguard`              |
| Password | `depguard_dev_password` |
| Database | `depguard`              |

Data persists in the `pgdata` Docker volume. `docker compose down` stops the database and keeps
the data; `docker compose down -v` deletes it.

### 2. Configure and run the backend

```bash
cd backend
cp .env.example .env     # DATABASE_URL already points at the Docker database
# Then set JWT_SECRET in .env to your own random value (the server refuses the example one):
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
npm install              # also generates the Prisma client
npm run db:migrate       # creates the tables (first run: name the migration, e.g. "init")
npm run dev              # API on http://localhost:4000
```

Check the connection: <http://localhost:4000/api/health/db> should return
`{"status":"ok","database":"connected"}`.

### 3. Run the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev              # web app on http://localhost:5173
```

Open the app and create an account on the sign-up page. After sign-in, the Projects page shows
"API connected" and "Database connected" when everything is running. If not, it tells you which part
is down and the command to start it. In development, Vite forwards `/api/...`
requests to the backend on port 4000.

```
browser ─► localhost:5173 (Vite) ──/api──► localhost:4000 (Express) ─► localhost:5433 (PostgreSQL)
```

### How the backend connects to the database

```
backend/.env  DATABASE_URL=postgresql://depguard:...@localhost:5433/depguard
     │
     ├─► prisma.config.ts    used by the Prisma CLI (migrate, studio)
     └─► src/config/env.ts   validated at startup ─► src/db/prisma.ts (PrismaClient + pg adapter)
```

### Useful commands (run in `backend/`)

| Command               | What it does                                 |
| --------------------- | -------------------------------------------- |
| `npm run db:up`       | Start the database container                 |
| `npm run db:down`     | Stop it (data kept)                          |
| `npm run db:psql`     | Open a `psql` shell inside the container     |
| `npm run db:studio`   | Browse tables in Prisma Studio               |
| `npm run db:migrate`  | Create/apply a migration after schema edits  |
| `npm run db:reset`    | Drop everything and re-apply all migrations  |
| `npm test`            | Run the tests (database tests run only if `TEST_DATABASE_URL` is set) |
| `npm run db:test:prepare` | Create the `depguard_test` database and apply migrations (once, and after new migrations) |

To use a GUI client (DBeaver, pgAdmin, TablePlus), connect with the settings in the table above.

### Tests that use the database

Most tests need no database. The `*.db.test.ts` files check real SQL queries (for example, that
one user can never reach another user's project). They use a separate database, `depguard_test`,
in the same Docker container, so they never touch your development data:

```bash
cd backend
# .env needs TEST_DATABASE_URL (copy the line from .env.example)
npm run db:test:prepare   # creates depguard_test and applies migrations
npm test                  # now includes the database tests
```

Without `TEST_DATABASE_URL` those tests are skipped locally. CI always runs them. The database name
must end in `_test` or `_ci`, or the tests refuse to run.

On Windows, run the tests from `D:\...`, not `d:\...`: with a lower-case drive letter Vitest loads
itself twice and every test fails with "Cannot read properties of undefined (reading 'config')".

## Documentation

- [Project guide](docs/project_20_dependency_vulnerability_dashboard_guide.md)
- [Progress tracker](docs/Project%2020%20Progress%20Tracker.md)
- [Daily & weekly report templates](docs/Project%2020%20Daily%20%26%20Weekly%20Report%20Templates.md)
- [Git & CI/CD workflow](docs/Git%20and%20CI-CD%20Workflow.md)
- [UI wireframes](docs/wireframes/README.md)
- Clickable prototype: `docs/DepGuard Scanner Demo.html` (download and open in a browser)

## Status

Phase 2: core build. Sign-up, sign-in and sign-out work; projects and lockfile upload come next.
See the [progress tracker](docs/Project%2020%20Progress%20Tracker.md).
