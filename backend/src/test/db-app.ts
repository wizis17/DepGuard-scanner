import { randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../app.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createPrismaUserStore } from "../modules/auth/prisma-user-store.js";
import { createSessionTokens } from "../modules/auth/token.js";
import type { GitHubApi } from "../modules/github/github-api.js";
import { createPrismaConnectionStore } from "../modules/github/prisma-connection-store.js";
import { createSecretBox } from "../modules/github/secret-box.js";
import { createPrismaHistoryStore } from "../modules/history/prisma-history-store.js";
import { createPrismaOwnershipStore } from "../modules/ownership/prisma-ownership-store.js";
import { createPrismaProjectStore } from "../modules/projects/prisma-project-store.js";
import { createPrismaScanStore } from "../modules/scans/prisma-scan-store.js";
import { TEST_JWT_SECRET } from "./build-app.js";

const offline = async (): Promise<never> => {
  throw new Error("This test didn't expect a GitHub call");
};

/**
 * The app wired as server.ts does it, on a test database (tracker 14.3): what a request really does
 * to PostgreSQL, not to a stand-in. Scans the app asks to start are only recorded in `started`.
 * `cleanUp` removes every account made here, and with it their projects and scans.
 */
export function createDbApp(prisma: PrismaClient, githubApi: Partial<GitHubApi> = {}) {
  const tag = randomUUID().slice(0, 8);
  const started: string[] = [];
  const startScan = (scanId: string) => void started.push(scanId);
  const ownership = createPrismaOwnershipStore(prisma);
  const history = createPrismaHistoryStore(prisma);
  const connections = createPrismaConnectionStore(prisma, createSecretBox(randomBytes(32)));
  const app = createApp({
    corsOrigin: "http://localhost:5173",
    checkDb: async () => {},
    auth: { users: createPrismaUserStore(prisma), tokens: createSessionTokens(TEST_JWT_SECRET), secureCookies: false, loginLimit: 100, registerLimit: 100 },
    projects: { store: createPrismaProjectStore(prisma), ownership, history, startScan },
    scans: { store: createPrismaScanStore(prisma), ownership, history, startScan, reportLimit: 100 },
    github: {
      api: { findLockfiles: offline, readFile: offline, listRepos: offline, ...githubApi },
      connections,
      connect: { authorizeUrl: () => "https://github.com/login/oauth/authorize", connect: offline, revoke: async () => {} },
      importLimit: 100,
      anonymousImportLimit: 100,
    },
    scanLimit: 100,
  });

  return {
    app,
    started,
    connections,
    /** A new account, signed in. */
    async signUp(name: string) {
      const agent = request.agent(app);
      const res = await agent.post("/api/auth/register").send({ name, email: `${name}-${tag}@example.test`, password: `${name}-password` }).expect(201);
      return { agent, id: res.body.user.id as string };
    },
    cleanUp: () => prisma.user.deleteMany({ where: { email: { endsWith: `-${tag}@example.test` } } }),
  };
}
