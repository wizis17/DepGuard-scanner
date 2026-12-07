import { randomUUID } from "node:crypto";
import { EmailTakenError, type StoredUser, type UserStore } from "../modules/auth/user-store.js";

/** In-memory UserStore for route tests. `users` is exposed so tests can inspect what was saved. */
export function createMemoryUserStore() {
  const users = new Map<string, StoredUser>();

  const store: UserStore = {
    async create({ name, email, passwordHash }) {
      for (const u of users.values()) if (u.email === email) throw new EmailTakenError();
      const user = { id: randomUUID(), name, email, passwordHash };
      users.set(user.id, user);
      return { id: user.id, name, email };
    },
    async findByEmail(email) {
      for (const u of users.values()) if (u.email === email) return { ...u };
      return null;
    },
    async findById(id) {
      const u = users.get(id);
      return u ? { id: u.id, name: u.name, email: u.email } : null;
    },
  };

  return { store, users };
}
