import { createApp, type AppOptions } from "../app.js";
import type { GitHubSignIn } from "../modules/auth/github-client.js";
import { createSessionTokens } from "../modules/auth/token.js";
import { createMemoryProjectStore } from "./memory-project-store.js";
import { createMemoryUserStore } from "./memory-user-store.js";

export const TEST_JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";

/**
 * An app wired with in-memory users, projects and scans, so tests need no database. Scans the
 * app asks to start are only recorded in `started` (the scan run has its own tests).
 */
export function buildTestApp(
  overrides: Partial<AppOptions> = {},
  { reportLimit = 100, loginLimit = 100, github }: { reportLimit?: number; loginLimit?: number; github?: GitHubSignIn } = {},
) {
  const memory = createMemoryUserStore();
  const projects = createMemoryProjectStore();
  const started: string[] = [];
  const startScan = (scanId: string) => void started.push(scanId);
  const options: AppOptions = {
    corsOrigin: "http://localhost:5173",
    checkDb: async () => {},
    auth: {
      users: memory.store,
      tokens: createSessionTokens(TEST_JWT_SECRET),
      secureCookies: false,
      loginLimit,
      registerLimit: 100,
      github,
    },
    projects: {
      store: projects.store,
      ownership: projects.ownership,
      history: projects.history,
      startScan,
    },
    scans: { store: projects.scans, ownership: projects.ownership, history: projects.history, startScan, reportLimit },
    ...overrides,
  };
  return { app: createApp(options), users: memory.users, options, projects, started };
}
