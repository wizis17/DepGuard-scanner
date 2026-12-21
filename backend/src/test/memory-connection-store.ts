import type { ConnectionStore, GitHubConnection } from "../modules/github/connection-store.js";

/** GitHub connections in a Map, for HTTP tests (no encryption: nothing leaves the process). */
export function createMemoryConnectionStore(): ConnectionStore & { rows: Map<string, GitHubConnection> } {
  const rows = new Map<string, GitHubConnection>();
  return {
    rows,
    async get(userId) {
      const row = rows.get(userId);
      return row ? { ...row } : null;
    },
    async save(userId, connection) {
      rows.set(userId, { ...connection });
    },
    async remove(userId) {
      return rows.delete(userId);
    },
  };
}
