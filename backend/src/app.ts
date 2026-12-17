import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { createAuthRouter, type AuthOptions } from "./modules/auth/auth.routes.js";
import { createProjectsRouter, type ProjectsOptions } from "./modules/projects/projects.routes.js";
import { createFindingsRouter } from "./modules/scans/findings.routes.js";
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
}

export function createApp({ corsOrigin, checkDb, auth, projects, scans }: AppOptions) {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: corsOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use("/api/auth", createAuthRouter(auth));
  app.use("/api/projects", createProjectsRouter(projects, auth.tokens));
  app.use("/api/scans", createScansRouter(scans, auth.tokens));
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
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(errorHandler);

  return app;
}
