import { randomUUID } from "node:crypto";
import { EmailTakenError, type StoredUser, type UserStore } from "../modules/auth/user-store.js";

/** In-memory UserStore for route tests. `users` is exposed so tests can inspect what was saved. */
export function createMemoryUserStore() {
  const users = new Map<string, StoredUser & { githubId: string | null }>();

  const store: UserStore = {
    async create({ name, email, passwordHash, githubId = null }) {
      // Both unique, like the database (users.email, users.githubId).
      for (const u of users.values()) if (u.email === email || (githubId !== null && u.githubId === githubId)) throw new EmailTakenError();
      const user = { id: randomUUID(), name, email, passwordHash, githubId };
      users.set(user.id, user);
      return { id: user.id, name, email };
    },
    async findByEmail(email) {
      for (const u of users.values()) if (u.email === email) return { id: u.id, name: u.name, email: u.email, passwordHash: u.passwordHash };
      return null;
    },
    async findByGitHubId(githubId) {
      for (const u of users.values()) if (u.githubId === githubId) return { id: u.id, name: u.name, email: u.email };
      return null;
    },
    async findById(id) {
      const u = users.get(id);
      return u ? { id: u.id, name: u.name, email: u.email } : null;
    },
  };

  return { store, users };
}
