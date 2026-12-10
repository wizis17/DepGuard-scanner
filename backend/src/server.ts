import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { checkDatabase, prisma } from "./db/prisma.js";
import { createPrismaUserStore } from "./modules/auth/prisma-user-store.js";
import { createSessionTokens } from "./modules/auth/token.js";
import { createPrismaOwnershipStore } from "./modules/ownership/prisma-ownership-store.js";
import { createPrismaProjectStore } from "./modules/projects/prisma-project-store.js";
import { createPrismaScanStore } from "./modules/scans/prisma-scan-store.js";

const ownership = createPrismaOwnershipStore(prisma);

const app = createApp({
  corsOrigin: env.CORS_ORIGIN,
  checkDb: checkDatabase,
  auth: {
    users: createPrismaUserStore(prisma),
    tokens: createSessionTokens(env.JWT_SECRET),
    secureCookies: env.NODE_ENV === "production",
    loginLimit: 10,
    registerLimit: 10,
  },
  projects: {
    store: createPrismaProjectStore(prisma),
    ownership,
  },
  scans: {
    store: createPrismaScanStore(prisma),
    ownership,
  },
});

const server = app.listen(env.PORT, async () => {
  console.log(`DepGuard API listening on http://localhost:${env.PORT}`);
  try {
    await checkDatabase();
    console.log("Database: connected");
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
