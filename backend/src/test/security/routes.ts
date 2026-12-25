import type { Express } from "express";
import type request from "supertest";

/** Ids of one user's things, to be asked for by someone else. */
export interface Ids {
  project: string;
  scan: string;
  otherScan: string;
  finding: string;
}

export interface ProtectedRoute {
  /** As it is written in its router, e.g. "GET /:projectId/history". */
  route: string;
  method: "get" | "post" | "patch" | "delete";
  /** The whole path. */
  path: (ids: Ids) => string;
  /** Whose id is in the path; null for a route about the signed-in person themselves. */
  owned: keyof Pick<Ids, "project" | "scan" | "finding"> | null;
  /** What the owner gets, so a 404 for someone else means "not yours" and not "broken". */
  ownerGets: number;
  send?: (req: request.Test) => request.Test;
}

const LOCKFILE = Buffer.from(JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/ms": { version: "2.1.3" } } }));
const REPO = { repo: "octo/shop", branch: "main" };

/** Every route that needs a session (guide §15). `security/access.test.ts` fails when one is missing here. */
export const PROTECTED: ProtectedRoute[] = [
  { route: "GET /me", method: "get", path: () => "/api/auth/me", owned: null, ownerGets: 200 },
  { route: "GET /connection", method: "get", path: () => "/api/github/connection", owned: null, ownerGets: 200 },
  { route: "GET /connect", method: "get", path: () => "/api/github/connect", owned: null, ownerGets: 302 },
  { route: "GET /repos", method: "get", path: () => "/api/github/repos", owned: null, ownerGets: 200 },
  { route: "POST /lockfiles", method: "post", path: () => "/api/github/lockfiles", owned: null, ownerGets: 200, send: (r) => r.send(REPO) },
  { route: "GET /", method: "get", path: () => "/api/projects", owned: null, ownerGets: 200 },
  { route: "POST /", method: "post", path: () => "/api/projects", owned: null, ownerGets: 201, send: (r) => r.send({ name: "made" }) },
  { route: "GET /:projectId", method: "get", path: (i) => `/api/projects/${i.project}`, owned: "project", ownerGets: 200 },
  { route: "GET /:projectId/history", method: "get", path: (i) => `/api/projects/${i.project}/history`, owned: "project", ownerGets: 200 },
  { route: "PATCH /:projectId", method: "patch", path: (i) => `/api/projects/${i.project}`, owned: "project", ownerGets: 200, send: (r) => r.send({ name: "renamed" }) },
  {
    route: "POST /:projectId/scans",
    method: "post",
    path: (i) => `/api/projects/${i.project}/scans`,
    owned: "project",
    ownerGets: 202,
    send: (r) => r.attach("lockfile", LOCKFILE, "package-lock.json"),
  },
  {
    route: "POST /:projectId/github/lockfiles",
    method: "post",
    path: (i) => `/api/projects/${i.project}/github/lockfiles`,
    owned: "project",
    ownerGets: 200,
    send: (r) => r.send(REPO),
  },
  {
    route: "POST /:projectId/github/scans",
    method: "post",
    path: (i) => `/api/projects/${i.project}/github/scans`,
    owned: "project",
    ownerGets: 202,
    send: (r) => r.send({ ...REPO, commit: "c".repeat(40), path: "package-lock.json" }),
  },
  { route: "GET /:scanId", method: "get", path: (i) => `/api/scans/${i.scan}`, owned: "scan", ownerGets: 200 },
  { route: "GET /:scanId/findings", method: "get", path: (i) => `/api/scans/${i.scan}/findings`, owned: "scan", ownerGets: 200 },
  { route: "GET /:scanId/dependencies", method: "get", path: (i) => `/api/scans/${i.scan}/dependencies`, owned: "scan", ownerGets: 200 },
  { route: "GET /:scanId/report", method: "get", path: (i) => `/api/scans/${i.scan}/report?format=csv`, owned: "scan", ownerGets: 200 },
  { route: "GET /:scanId/compare", method: "get", path: (i) => `/api/scans/${i.scan}/compare?with=${i.otherScan}`, owned: "scan", ownerGets: 200 },
  { route: "POST /:scanId/rescan", method: "post", path: (i) => `/api/scans/${i.scan}/rescan`, owned: "scan", ownerGets: 202 },
  { route: "GET /:findingId", method: "get", path: (i) => `/api/findings/${i.finding}`, owned: "finding", ownerGets: 200 },
  // Last: these take away what the others need.
  { route: "DELETE /connection", method: "delete", path: () => "/api/github/connection", owned: null, ownerGets: 204 },
  { route: "DELETE /:projectId", method: "delete", path: (i) => `/api/projects/${i.project}`, owned: "project", ownerGets: 204 },
  { route: "POST /logout", method: "post", path: () => "/api/auth/logout", owned: null, ownerGets: 204 },
];

/** Open to everyone on purpose: signing in, what the sign-in page needs, GitHub's two ways back, and health. */
export const PUBLIC = [
  "POST /register",
  "POST /login",
  "GET /providers",
  "GET /github",
  "GET /github/callback",
  "GET /", // the connect callback, at /api/auth/github/callback/connect; it reads the session itself
  "GET /api/health",
  "GET /api/health/db",
];

type Layer = { route?: { path: string; stack: { method: string }[] }; handle?: { stack?: Layer[] } };

/** Every route the app really has, as "METHOD path" in its own router. */
export function routesOf(app: Express): string[] {
  const walk = (stack: Layer[]): string[] =>
    stack.flatMap((layer) => {
      if (layer.route) return [...new Set(layer.route.stack.map((s) => s.method.toUpperCase()))].map((method) => `${method} ${layer.route!.path}`);
      return layer.handle?.stack ? walk(layer.handle.stack) : [];
    });
  return walk((app as unknown as { router: { stack: Layer[] } }).router.stack);
}
