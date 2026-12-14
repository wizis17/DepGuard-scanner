import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import type { OwnedResource, OwnershipStore } from "./ownership-store.js";
import { createPrismaOwnershipStore } from "./prisma-ownership-store.js";

const url = testDatabaseUrl();
const RESOURCES: OwnedResource[] = ["project", "scan", "finding"];

type Tree = Record<OwnedResource, string>;

// Runs the real queries against PostgreSQL: the ownership rule lives in their WHERE clauses,
// so an in-memory fake can't prove it. Needs TEST_DATABASE_URL (see backend/.env.example).
describe.skipIf(!url)("Prisma ownership store (real database)", () => {
  let prisma: PrismaClient;
  let store: OwnershipStore;
  const userIds: string[] = [];
  let vulnerabilityId: string;
  let alice: { id: string; tree: Tree };
  let bob: { id: string; tree: Tree };

  /** A user with one project → scan → dependency → finding chain. */
  async function userWithTree(name: string, tag: string) {
    const user = await prisma.user.create({
      data: { name, email: `${name.toLowerCase()}-${tag}@example.test`, passwordHash: "not-a-real-hash" },
    });
    userIds.push(user.id);
    const project = await prisma.project.create({ data: { userId: user.id, name: `${name}'s shop-api` } });
    const scan = await prisma.scan.create({ data: { projectId: project.id, sourceFileName: "package-lock.json" } });
    const dependency = await prisma.dependency.create({
      data: { scanId: scan.id, packageName: "lodash", version: "4.17.20", isDirect: true },
    });
    const finding = await prisma.scanFinding.create({
      data: { scanId: scan.id, dependencyId: dependency.id, vulnerabilityId },
    });
    return { id: user.id, tree: { project: project.id, scan: scan.id, finding: finding.id } };
  }

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    store = createPrismaOwnershipStore(prisma);
    const tag = randomUUID().slice(0, 8);
    const osvId = `TEST-OWNERSHIP-${tag}`;
    vulnerabilityId = (await prisma.vulnerability.create({ data: { osvId, record: { id: osvId, modified: "2026-01-01T00:00:00Z" } } })).id;
    alice = await userWithTree("Alice", tag);
    bob = await userWithTree("Bob", tag);
  });

  afterAll(async () => {
    if (!prisma) return;
    // Deleting the users cascades to their projects, scans, dependencies and findings.
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (vulnerabilityId) await prisma.vulnerability.delete({ where: { id: vulnerabilityId } });
    await prisma.$disconnect();
  });

  it.each(RESOURCES)("says the owner owns their %s", async (resource) => {
    expect(await store.isOwner(resource, alice.tree[resource], alice.id)).toBe(true);
    expect(await store.isOwner(resource, bob.tree[resource], bob.id)).toBe(true);
  });

  it.each(RESOURCES)("says another user does not own the %s, in both directions", async (resource) => {
    expect(await store.isOwner(resource, alice.tree[resource], bob.id)).toBe(false);
    expect(await store.isOwner(resource, bob.tree[resource], alice.id)).toBe(false);
  });

  it.each(RESOURCES)("says no for a %s id that does not exist", async (resource) => {
    expect(await store.isOwner(resource, randomUUID(), alice.id)).toBe(false);
  });

  it("does not mix up resource types (a project id is not a scan id)", async () => {
    expect(await store.isOwner("scan", alice.tree.project, alice.id)).toBe(false);
    expect(await store.isOwner("finding", alice.tree.scan, alice.id)).toBe(false);
  });
});
