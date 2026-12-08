import { randomUUID } from "node:crypto";
import type { OwnershipStore } from "../modules/ownership/ownership-store.js";
import type { ProjectDetail, ProjectStore, ProjectSummary, ScanSummary } from "../modules/projects/project-store.js";

interface Row {
  userId: string;
  project: Omit<ProjectSummary, "lastScanAt">;
  scans: ScanSummary[]; // newest first
  order: number; // breaks ties when two projects change in the same millisecond
}

const summary = (row: Row): ProjectSummary => ({ ...row.project, lastScanAt: row.scans[0]?.createdAt ?? null });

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
        .map(summary);
    },
    async create(userId, { name, description }) {
      const now = new Date();
      const row: Row = {
        userId,
        project: { id: randomUUID(), name, description, createdAt: now, updatedAt: now },
        scans: [],
        order: ++counter,
      };
      rows.set(row.project.id, row);
      return summary(row);
    },
    async get(id, userId): Promise<ProjectDetail | null> {
      const row = mine(id, userId);
      return row ? { ...summary(row), scans: row.scans.map((scan) => ({ ...scan })) } : null;
    },
    async update(id, userId, changes) {
      const row = mine(id, userId);
      if (!row) return null;
      Object.assign(row.project, changes, { updatedAt: new Date() });
      row.order = ++counter;
      return summary(row);
    },
    async delete(id, userId) {
      return mine(id, userId) ? rows.delete(id) : false;
    },
    async addScan(projectId, userId, { sourceFileName }) {
      const row = mine(projectId, userId);
      if (!row) return null;
      const scan: ScanSummary = { id: randomUUID(), status: "PENDING", sourceFileName, createdAt: new Date(), completedAt: null };
      row.scans.unshift(scan);
      return { ...scan };
    },
  };

  const ownership: OwnershipStore = {
    async isOwner(resource, id, userId) {
      return resource === "project" && mine(id, userId) !== undefined;
    },
  };

  return { store, ownership };
}
