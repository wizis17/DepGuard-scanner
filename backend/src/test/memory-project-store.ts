import { randomUUID } from "node:crypto";
import type { OwnershipStore } from "../modules/ownership/ownership-store.js";
import type { ProjectDetail, ProjectStore, ProjectSummary } from "../modules/projects/project-store.js";

interface Row {
  userId: string;
  project: ProjectSummary;
  order: number; // breaks ties when two projects change in the same millisecond
}

/** Projects kept in a Map, plus an ownership store that reads the same Map. For HTTP tests. */
export function createMemoryProjectStore() {
  const rows = new Map<string, Row>();
  let counter = 0;

  const mine = (id: string, userId: string) => {
    const row = rows.get(id);
    return row && row.userId === userId ? row : undefined;
  };

  const store: ProjectStore = {
    async listForUser(userId) {
      return [...rows.values()]
        .filter((row) => row.userId === userId)
        .sort((a, b) => b.project.updatedAt.getTime() - a.project.updatedAt.getTime() || b.order - a.order)
        .map((row) => ({ ...row.project }));
    },
    async create(userId, { name, description }) {
      const now = new Date();
      const project = { id: randomUUID(), name, description, createdAt: now, updatedAt: now, lastScanAt: null };
      rows.set(project.id, { userId, project, order: ++counter });
      return { ...project };
    },
    async get(id, userId): Promise<ProjectDetail | null> {
      const row = mine(id, userId);
      return row ? { ...row.project, scans: [] } : null;
    },
    async update(id, userId, changes) {
      const row = mine(id, userId);
      if (!row) return null;
      Object.assign(row.project, changes, { updatedAt: new Date() });
      row.order = ++counter;
      return { ...row.project };
    },
    async delete(id, userId) {
      return mine(id, userId) ? rows.delete(id) : false;
    },
  };

  const ownership: OwnershipStore = {
    async isOwner(resource, id, userId) {
      return resource === "project" && mine(id, userId) !== undefined;
    },
  };

  return { store, ownership };
}
