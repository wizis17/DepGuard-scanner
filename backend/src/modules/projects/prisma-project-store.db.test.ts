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
  const advisory = `TEST-${randomUUID().slice(0, 8)}`;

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
    await prisma.vulnerability.deleteMany({ where: { osvId: { startsWith: advisory } } });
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

  it("links a project to the repo of its newest scan when that scan came from GitHub (tracker 13.5)", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });
    expect(project.linkedRepo).toBeNull();
    await prisma.scan.create({
      data: {
        projectId: project.id,
        sourceFileName: "apps/web/package-lock.json",
        sourceRepo: "octo/shop",
        sourceRef: "main",
        sourceCommit: "a".repeat(40),
        createdAt: new Date("2026-12-01T09:00:00Z"),
      },
    });
    const [linked] = await store.listForUser(alice);
    expect(linked?.linkedRepo).toEqual({ repo: "octo/shop", ref: "main", path: "apps/web/package-lock.json" });

    // A newer upload: the project is now fed by hand, so it isn't linked any more.
    await prisma.scan.create({ data: { projectId: project.id, sourceFileName: "package-lock.json", createdAt: new Date("2026-12-02T09:00:00Z") } });
    expect((await store.get(project.id, alice))?.linkedRepo).toBeNull();
  });

  it("gives each scan its number of findings, so a finished scan with findings never looks clean (D36)", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });
    const clean = await prisma.scan.create({ data: { projectId: project.id, sourceFileName: "package-lock.json", status: "COMPLETED" } });
    const scan = await prisma.scan.create({
      data: { projectId: project.id, sourceFileName: "package-lock.json", status: "COMPLETED", createdAt: new Date(Date.now() + 1000) },
    });
    const dependency = await prisma.dependency.create({ data: { scanId: scan.id, packageName: "lodash", version: "4.17.20", isDirect: true } });
    for (const osvId of [`${advisory}-1`, `${advisory}-2`]) {
      const vulnerability = await prisma.vulnerability.create({ data: { osvId, record: { id: osvId } } });
      await prisma.scanFinding.create({ data: { scanId: scan.id, dependencyId: dependency.id, vulnerabilityId: vulnerability.id } });
    }

    const detail = await store.get(project.id, alice);

    expect(detail?.scans.map((s) => [s.id, s.findingCount])).toEqual([
      [scan.id, 2],
      [clean.id, 0],
    ]);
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
    expect(await store.addScan(missing, alice, { sourceFileName: "package-lock.json", dependencies: [] })).toBeNull();
  });

  it("queues a PENDING scan on the owner's project", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });

    const scan = await store.addScan(project.id, alice, { sourceFileName: "package-lock.json", dependencies: [] });

    expect(scan).toEqual({
      id: expect.any(String),
      status: "PENDING",
      sourceFileName: "package-lock.json",
      createdAt: expect.any(Date),
      completedAt: null,
      findingCount: 0,
      source: null,
    });
    expect((await store.get(project.id, alice))?.scans).toEqual([scan]);
  });

  it("never queues a scan on another user's project", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });

    expect(
      await store.addScan(project.id, bob, { sourceFileName: "package-lock.json", dependencies: [dependency("lodash", 0)] }),
    ).toBeNull();
    expect(await prisma.scan.count({ where: { projectId: project.id } })).toBe(0);
    expect(await prisma.dependency.count({ where: { scan: { projectId: project.id } } })).toBe(0);
  });

  it("keeps the skipped lockfile entries and package.json warnings with the scan (tracker 9.3)", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });
    const skipped = [{ path: "node_modules/is-number", reason: "not from the npm registry" }];
    const warnings = [
      { package: null, message: 'package.json is for "a", but the lockfile is for "b". Check that both files come from the same project.' },
      { package: "express", message: "\"express\" is in package.json but not in the lockfile, so it wasn't scanned." },
    ];

    const scan = await store.addScan(project.id, alice, { sourceFileName: "package-lock.json", dependencies: [], skipped, warnings });

    const row = await prisma.scan.findUniqueOrThrow({ where: { id: scan!.id } });
    expect(row.skippedEntries).toEqual(skipped);
    expect(row.manifestWarnings).toEqual(warnings);
  });

  it("saves where a GitHub import came from, and null for an upload (tracker 13.4, D49)", async () => {
    const project = await store.create(alice, { name: "repo", description: null });
    const source = { repo: "octo/shop", ref: "main", commit: "a".repeat(40) };

    const imported = await store.addScan(project.id, alice, { sourceFileName: "packages/web/package-lock.json", dependencies: [], source });
    const uploaded = await store.addScan(project.id, alice, { sourceFileName: "package-lock.json", dependencies: [] });

    expect(imported?.source).toEqual(source);
    expect(uploaded?.source).toBeNull();
    const scans = (await store.get(project.id, alice))!.scans;
    expect(scans.find((s) => s.id === imported!.id)?.source).toEqual(source);
    expect(scans.find((s) => s.id === uploaded!.id)?.source).toBeNull();
  });

  it("saves the lockfile's packages with the scan (tracker 7.1)", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });

    const scan = await store.addScan(project.id, alice, {
      sourceFileName: "package-lock.json",
      dependencies: [
        { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash", requiredBy: [""] },
        { name: "ms", version: "2.0.0", isDirect: false, isDev: true, path: "node_modules/debug/node_modules/ms", requiredBy: ["node_modules/debug"] },
      ],
    });

    const rows = await prisma.dependency.findMany({
      where: { scanId: scan!.id },
      orderBy: { packageName: "asc" },
      select: { packageName: true, ecosystem: true, version: true, isDirect: true, isDev: true, lockfilePath: true, requiredBy: true },
    });
    expect(rows).toEqual([
      { packageName: "lodash", ecosystem: "npm", version: "4.17.20", isDirect: true, isDev: false, lockfilePath: "node_modules/lodash", requiredBy: [""] },
      {
        packageName: "ms",
        ecosystem: "npm",
        version: "2.0.0",
        isDirect: false,
        isDev: true,
        lockfilePath: "node_modules/debug/node_modules/ms",
        // Who loads it (tracker 12.2, D40).
        requiredBy: ["node_modules/debug"],
      },
    ]);
  });

  it("saves a lockfile with more packages than PostgreSQL takes in one statement", async () => {
    const project = await store.create(alice, { name: "monorepo", description: null });
    // 7 values per row; 10,000 rows is 70,000, over PostgreSQL's 65,535 parameter limit.
    const many = Array.from({ length: 10_000 }, (_, i) => dependency(`pkg-${i}`, i));

    const scan = await store.addScan(project.id, alice, { sourceFileName: "package-lock.json", dependencies: many });

    expect(await prisma.dependency.count({ where: { scanId: scan!.id } })).toBe(10_000);
    // About 1.5 s alone, but over 5 s (the default limit) while the whole suite runs beside it.
  }, 30_000);

  it("deletes the scan's packages together with the project", async () => {
    const project = await store.create(alice, { name: "shop-api", description: null });
    await store.addScan(project.id, alice, { sourceFileName: "package-lock.json", dependencies: [dependency("lodash", 0)] });

    await store.delete(project.id, alice);

    expect(await prisma.dependency.count({ where: { scan: { projectId: project.id } } })).toBe(0);
  });
});

function dependency(name: string, i: number) {
  return { name, version: `1.0.${i}`, isDirect: i % 2 === 0, isDev: false, path: `node_modules/${name}`, requiredBy: [""] };
}
