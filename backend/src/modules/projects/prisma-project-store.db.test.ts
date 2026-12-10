import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import type { ProjectStore } from "./project-store.js";
import { createPrismaProjectStore } from "./prisma-project-store.js";

const url = testDatabaseUrl();

// The ownership rule is inside these queries (WHERE ... AND userId = ?), so it is tested on
// PostgreSQL itself. Needs TEST_DATABASE_URL (see backend/.env.example).
describe.skipIf(!url)("Prisma project store (real database)", () => {
  let prisma: PrismaClient;
  let store: ProjectStore;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    store = createPrismaProjectStore(prisma);
    const tag = randomUUID().slice(0, 8);
    const user = (name: string) =>
      prisma.user.create({ data: { name, email: `${name}-${tag}@example.test`, passwordHash: "not-a-real-hash" } });
    alice = (await user("alice")).id;
    bob = (await user("bob")).id;
  });

  beforeEach(async () => {
    await prisma.project.deleteMany({ where: { userId: { in: [alice, bob] } } });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { id: { in: [alice, bob].filter(Boolean) } } });
    await prisma.$disconnect();
  });

  it("creates a project and lists only the owner's projects, most recently changed first", async () => {
    const first = await store.create(alice, { name: "first", description: null });
    await store.create(bob, { name: "bobs", description: null });
    const second = await store.create(alice, { name: "second", description: "Orders" });

    expect(second).toMatchObject({ name: "second", description: "Orders", lastScanAt: null });
    expect((await store.listForUser(alice)).map((p) => p.id)).toEqual([second.id, first.id]);
    expect((await store.listForUser(bob)).map((p) => p.name)).toEqual(["bobs"]);
  });

  it("returns the project with its scans newest first, and the newest scan date in the list", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });
    const older = await prisma.scan.create({
      data: { projectId: project.id, sourceFileName: "package-lock.json", createdAt: new Date("2026-11-20T09:00:00Z") },
    });
    const newer = await prisma.scan.create({
      data: { projectId: project.id, sourceFileName: "package-lock.json", status: "COMPLETED", createdAt: new Date("2026-12-01T14:32:00Z") },
    });

    const detail = await store.get(project.id, alice);
    expect(detail?.scans.map((s) => s.id)).toEqual([newer.id, older.id]);
    expect(detail?.scans[0]).toMatchObject({ status: "COMPLETED", sourceFileName: "package-lock.json", completedAt: null });

    const [listed] = await store.listForUser(alice);
    expect(listed?.lastScanAt).toEqual(new Date("2026-12-01T14:32:00Z"));
  });

  it("never returns, changes or deletes another user's project", async () => {
    const project = await store.create(alice, { name: "shop-api", description: "Orders" });

    expect(await store.get(project.id, bob)).toBeNull();
    expect(await store.update(project.id, bob, { name: "hacked" })).toBeNull();
    expect(await store.delete(project.id, bob)).toBe(false);

    expect(await store.get(project.id, alice)).toMatchObject({ name: "shop-api", description: "Orders" });
  });

  it("updates only the given fields and can clear the description", async () => {
    const project = await store.create(alice, { name: "shop-api", description: "Orders" });

    expect(await store.update(project.id, alice, { description: null })).toMatchObject({ name: "shop-api", description: null });
    expect(await store.update(project.id, alice, { name: "shop-api-v2" })).toMatchObject({ name: "shop-api-v2", description: null });
  });

  it("deletes the project together with its scans", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });
    await prisma.scan.create({ data: { projectId: project.id, sourceFileName: "package-lock.json" } });

    expect(await store.delete(project.id, alice)).toBe(true);
    expect(await store.get(project.id, alice)).toBeNull();
    expect(await prisma.scan.count({ where: { projectId: project.id } })).toBe(0);
  });

  it("returns null or false for an id that does not exist", async () => {
    const missing = randomUUID();
    expect(await store.get(missing, alice)).toBeNull();
    expect(await store.update(missing, alice, { name: "x" })).toBeNull();
    expect(await store.delete(missing, alice)).toBe(false);
    expect(await store.addScan(missing, alice, { sourceFileName: "package-lock.json" })).toBeNull();
  });

  it("queues a PENDING scan on the owner's project", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });

    const scan = await store.addScan(project.id, alice, { sourceFileName: "package-lock.json" });

    expect(scan).toEqual({
      id: expect.any(String),
      status: "PENDING",
      sourceFileName: "package-lock.json",
      createdAt: expect.any(Date),
      completedAt: null,
    });
    expect((await store.get(project.id, alice))?.scans).toEqual([scan]);
  });

  it("never queues a scan on another user's project", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });

    expect(await store.addScan(project.id, bob, { sourceFileName: "package-lock.json" })).toBeNull();
    expect(await prisma.scan.count({ where: { projectId: project.id } })).toBe(0);
  });
});
