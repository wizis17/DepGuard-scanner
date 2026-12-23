import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { checkDatabase, prisma } from "./db/prisma.js";
import { createGitHubClient, createGitHubConnect } from "./modules/auth/github-client.js";
import { createGitHubApi } from "./modules/github/github-api.js";
import { createPrismaConnectionStore } from "./modules/github/prisma-connection-store.js";
import { createSecretBox, readTokenKey } from "./modules/github/secret-box.js";
import { createPrismaUserStore } from "./modules/auth/prisma-user-store.js";
import { createSessionTokens } from "./modules/auth/token.js";
import { createAdvisoryCache } from "./modules/osv/advisory-cache.js";
import { createOsvClient } from "./modules/osv/osv-client.js";
import { createPrismaAdvisoryStore } from "./modules/osv/prisma-advisory-store.js";
import { createPrismaHistoryStore } from "./modules/history/prisma-history-store.js";
import { createPrismaOwnershipStore } from "./modules/ownership/prisma-ownership-store.js";
import { createPrismaProjectStore } from "./modules/projects/prisma-project-store.js";
import { createPrismaScanRunStore } from "./modules/scans/prisma-scan-run-store.js";
import { createPrismaScanStore } from "./modules/scans/prisma-scan-store.js";
import { resumeQueuedScans, runInBackground } from "./modules/scans/scan-queue.js";
import { createScanRunner } from "./modules/scans/scan-runner.js";

const ownership = createPrismaOwnershipStore(prisma);
const history = createPrismaHistoryStore(prisma);

// The scan run (guide §9 steps 6–8): OSV lookup, advisory records, matching, findings (D36).
const osv = createOsvClient();
const runStore = createPrismaScanRunStore(prisma);
const logError = (error: unknown) => console.error("Scan run:", error);
const runner = createScanRunner({
  store: runStore,
  osv,
  advisories: createAdvisoryCache({ osv, store: createPrismaAdvisoryStore(prisma) }),
  logError,
  logWarning: (message) => console.warn("Scan run:", message),
});

const startScan = runInBackground(runner, logError);

// "Connect GitHub" (tracker 13.4, D49) needs the OAuth app and the token key; pasting a public repo link needs neither.
const oauthApp =
  env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET, callbackUrl: env.GITHUB_CALLBACK_URL }
    : undefined;
const tokenKey = env.GITHUB_TOKEN_KEY ? readTokenKey(env.GITHUB_TOKEN_KEY) : null;
const canConnect = oauthApp !== undefined && tokenKey !== null;

const app = createApp({
  corsOrigin: env.CORS_ORIGIN,
  checkDb: checkDatabase,
  auth: {
    users: createPrismaUserStore(prisma),
    tokens: createSessionTokens(env.JWT_SECRET),
    secureCookies: env.NODE_ENV === "production",
    loginLimit: 10,
    registerLimit: 10,
    // Only when the OAuth app is set up (both variables; env.ts checks they come together).
    github: oauthApp ? createGitHubClient(oauthApp) : undefined,
  },
  projects: {
    store: createPrismaProjectStore(prisma),
    ownership,
    history,
    startScan,
  },
  scans: {
    store: createPrismaScanStore(prisma),
    ownership,
    history,
    startScan,
  },
  github: {
    api: createGitHubApi(),
    connections: canConnect ? createPrismaConnectionStore(prisma, createSecretBox(tokenKey!)) : undefined,
    connect: canConnect ? createGitHubConnect(oauthApp!) : undefined,
  },
});

const server = app.listen(env.PORT, async () => {
  console.log(`DepGuard API listening on http://localhost:${env.PORT}`);
  try {
    await checkDatabase();
    console.log("Database: connected");
    // Scans queued or cut off while the server was down (D36).
    void resumeQueuedScans({ store: runStore, runner, logError });
  } catch (err) {
    console.error("Database: NOT reachable — is the container running? (docker compose up -d db)");
    console.error(err instanceof Error ? err.message : err);
  }
});

async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
