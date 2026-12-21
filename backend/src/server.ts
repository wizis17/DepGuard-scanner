import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { checkDatabase, prisma } from "./db/prisma.js";
import { createGitHubClient } from "./modules/auth/github-client.js";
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
    github:
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? createGitHubClient({ clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET, callbackUrl: env.GITHUB_CALLBACK_URL })
        : undefined,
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
