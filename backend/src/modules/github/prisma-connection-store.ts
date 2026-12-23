import type { PrismaClient } from "../../generated/prisma/client.js";
import type { ConnectionStore } from "./connection-store.js";
import type { SecretBox } from "./secret-box.js";

/** The token is sealed on the way in and opened on the way out; PostgreSQL only ever sees ciphertext. */
export function createPrismaConnectionStore(prisma: PrismaClient, box: SecretBox): ConnectionStore {
  return {
    async get(userId) {
      const row = await prisma.gitHubConnection.findUnique({ where: { userId } });
      if (!row) return null;
      try {
        return { githubUserId: row.githubUserId, login: row.login, token: box.open(row.tokenCiphertext) };
      } catch {
        // GITHUB_TOKEN_KEY changed, or the row is damaged: the token is unusable. Treat the account
        // as not connected (it can connect again) rather than failing every GitHub request.
        console.warn("Connect GitHub: a stored token couldn't be opened (was GITHUB_TOKEN_KEY changed?); it was removed.");
        await prisma.gitHubConnection.deleteMany({ where: { userId } });
        return null;
      }
    },

    async save(userId, { githubUserId, login, token }) {
      const data = { githubUserId, login, tokenCiphertext: box.seal(token), connectedAt: new Date() };
      await prisma.gitHubConnection.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    },

    async remove(userId) {
      const { count } = await prisma.gitHubConnection.deleteMany({ where: { userId } });
      return count > 0;
    },
  };
}
