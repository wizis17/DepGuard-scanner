import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { sendInvalid } from "./http/invalid-input.js";
import { createAuthRouter, type AuthOptions } from "./modules/auth/auth.routes.js";
import { createGitHubConnectionRouters } from "./modules/github/github-connection.routes.js";
import { createGitHubImportRouter } from "./modules/github/github-import.routes.js";
import type { GitHubOptions } from "./modules/github/github-options.js";
import { createProjectsRouter, type ProjectsOptions } from "./modules/projects/projects.routes.js";
import { createFindingsRouter } from "./modules/scans/findings.routes.js";
import { createScanLimit } from "./modules/scans/scan-limit.js";
import { createScansRouter, type ScansOptions } from "./modules/scans/scans.routes.js";

export interface AppOptions {
  corsOrigin: string;
  /** Resolves when the database is reachable. Injected so tests need no real DB. */
  checkDb: () => Promise<void>;
  /** User store, token signer and cookie settings. Injected so tests need no real DB. */
  auth: AuthOptions;
  /** Project store and ownership checks. Injected so tests need no real DB. */
  projects: ProjectsOptions;
  /** Scan store and ownership checks. Injected so tests need no real DB. */
  scans: ScansOptions;
  /** GitHub REST API and, when set up, "Connect GitHub" (tracker 13.4). Injected so tests need no network. */
  github: GitHubOptions;
  /** Scans each person may start per hour, however they start them (D56). Default 30. */
  scanLimit?: number;
}

export function createApp({ corsOrigin, checkDb, auth, projects, scans, github, scanLimit = 30 }: AppOptions) {
  const app = express();
  const limit = createScanLimit(scanLimit);

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: corsOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // Connect GitHub (tracker 13.4): its callback sits below the sign-in callback, so it goes first.
  const connection = createGitHubConnectionRouters({ github, ownership: projects.ownership, secureCookies: auth.secureCookies }, auth.tokens);
  app.use("/api/auth/github/callback/connect", connection.callback);
  app.use("/api/auth", createAuthRouter({ ...auth, githubConnect: Boolean(github.connections && github.connect) }));
  const imports = createGitHubImportRouter({ github, projects, scanLimit: limit }, auth.tokens);
  app.use("/api/github", imports.github);
  app.use("/api/github", connection.api);
  // Before the projects router, whose requireAuth would otherwise answer first.
  app.use("/api/projects", imports.projects);
  app.use("/api/projects", createProjectsRouter({ ...projects, scanLimit: limit }, auth.tokens));
  app.use("/api/scans", createScansRouter({ ...scans, scanLimit: limit }, auth.tokens));
  app.use("/api/findings", createFindingsRouter(scans, auth.tokens));

  // Liveness: the process is up.
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Readiness: the process can reach PostgreSQL.
  app.get("/api/health/db", async (_req, res) => {
    try {
      await checkDb();
      res.json({ status: "ok", database: "connected" });
    } catch {
      // Don't leak connection details (host, user) to the client.
      res.status(503).json({ status: "error", database: "unreachable" });
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    // A request Express couldn't read (broken JSON, too large, a bad address) is the sender's mistake.
    // It isn't logged: the error carries the whole body, which on sign-in holds a password.
    const status: unknown = err?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      if (err.type === "entity.parse.failed") return sendInvalid(res, [{ field: "body", message: "This request isn't valid JSON." }]);
      return void res.status(status).json({ error: status === 413 ? "Request too large" : "Bad request" });
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(errorHandler);

  return app;
}
