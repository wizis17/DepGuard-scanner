import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createPrismaProjectStore } from "../projects/prisma-project-store.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import { createPrismaScanStore } from "./prisma-scan-store.js";
import type { ScanStore } from "./scan-store.js";

const url = testDatabaseUrl();

// The owner is part of the query (scan → project → user), so it is tested on PostgreSQL itself.
describe.skipIf(!url)("Prisma scan store (real database)", () => {
  let prisma: PrismaClient;
  let scans: ScanStore;
  let alice: string;
  let bob: string;
  let scanId: string;

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    scans = createPrismaScanStore(prisma);
    const tag = randomUUID().slice(0, 8);
    const user = (name: string) =>
      prisma.user.create({ data: { name, email: `${name}-${tag}@example.test`, passwordHash: "not-a-real-hash" } });
    alice = (await user("alice")).id;
    bob = (await user("bob")).id;

    const projects = createPrismaProjectStore(prisma);
    const project = await projects.create(alice, { name: "shop-api", description: null });
    const scan = await projects.addScan(project.id, alice, {
      sourceFileName: "package-lock.json",
      dependencies: [
        { name: "zod", version: "3.0.0", isDirect: false, isDev: false, path: "node_modules/ansi/node_modules/zod" },
        { name: "zod", version: "4.1.0", isDirect: true, isDev: false, path: "node_modules/zod" },
        { name: "ansi", version: "1.0.0", isDirect: true, isDev: false, path: "node_modules/ansi" },
        { name: "@types/ms", version: "0.7.34", isDirect: true, isDev: true, path: "node_modules/@types/ms" },
      ],
    });
    scanId = scan!.id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { id: { in: [alice, bob].filter(Boolean) } } });
    await prisma.$disconnect();
  });

  it("lists the owner's packages by name, direct copy first, with scoped names before letters", async () => {
    const list = await scans.listDependencies(scanId, alice);

    expect(list?.map((d) => `${d.name}@${d.version}`)).toEqual(["@types/ms@0.7.34", "ansi@1.0.0", "zod@4.1.0", "zod@3.0.0"]);
    expect(list?.[0]).toEqual({
      id: expect.any(String),
      name: "@types/ms",
      version: "0.7.34",
      isDirect: true,
      isDev: true,
      path: "node_modules/@types/ms",
      uncheckedReason: null,
    });
  });

  it("says why a package couldn't be checked, once the scan run has recorded it (tracker 9.3)", async () => {
    await prisma.dependency.updateMany({
      where: { scanId, packageName: "ansi" },
      data: { uncheckedReason: "OSV answered HTTP 503" },
    });

    const list = await scans.listDependencies(scanId, alice);

    expect(list?.map((d) => [d.name, d.uncheckedReason])).toEqual([
      ["@types/ms", null],
      ["ansi", "OSV answered HTTP 503"],
      ["zod", null],
      ["zod", null],
    ]);
  });

  it("returns null for another user's scan and for an unknown id", async () => {
    expect(await scans.listDependencies(scanId, bob)).toBeNull();
    expect(await scans.listDependencies(randomUUID(), alice)).toBeNull();
  });

  describe("rescan (tracker 12.4, D39)", () => {
    it("copies the packages with their paths, skipped entries and warnings, but not what the scan run decided", async () => {
      const projects = createPrismaProjectStore(prisma);
      const project = await projects.create(alice, { name: "again", description: null });
      const source = (await projects.addScan(project.id, alice, {
        sourceFileName: "package-lock.json",
        dependencies: [
          { name: "a", version: "1.0.0", isDirect: true, isDev: false, path: "node_modules/a", requiredBy: [""] },
          { name: "b", version: "2.0.0", isDirect: false, isDev: true, path: "node_modules/b", requiredBy: ["node_modules/a"] },
        ],
        skipped: [{ path: "node_modules/c", reason: "not from the npm registry" }],
        warnings: [{ package: "a", message: "out of date" }],
      }))!;
      await prisma.scan.update({ where: { id: source.id }, data: { status: "PARTIAL" } });
      await prisma.dependency.updateMany({ where: { scanId: source.id, packageName: "b" }, data: { uncheckedReason: "OSV answered HTTP 503" } });

      const result = await scans.rescan(source.id, alice);

      expect(result).toEqual({
        ok: true,
        scan: { id: expect.any(String), status: "PENDING", sourceFileName: "package-lock.json", createdAt: expect.any(Date), completedAt: null, findingCount: 0, source: null },
      });
      const made = await prisma.scan.findUnique({ where: { id: (result as { scan: { id: string } }).scan.id }, include: { dependencies: true } });
      expect(made).toMatchObject({
        projectId: project.id,
        skippedEntries: [{ path: "node_modules/c", reason: "not from the npm registry" }],
        manifestWarnings: [{ package: "a", message: "out of date" }],
      });
      expect(made!.dependencies.map((d) => [d.packageName, d.version, d.isDirect, d.isDev, d.lockfilePath, d.requiredBy, d.uncheckedReason]).sort()).toEqual([
        ["a", "1.0.0", true, false, "node_modules/a", [""], null],
        ["b", "2.0.0", false, true, "node_modules/b", ["node_modules/a"], null],
      ]);
      expect(await prisma.dependency.count({ where: { scanId: source.id } })).toBe(2); // the earlier scan is untouched
    });

    it("refuses a scan that is still queued or running, and returns null for another user's scan", async () => {
      const projects = createPrismaProjectStore(prisma);
      const project = await projects.create(alice, { name: "busy", description: null });
      const queued = (await projects.addScan(project.id, alice, { sourceFileName: "package-lock.json", dependencies: [] }))!;

      expect(await scans.rescan(queued.id, alice)).toEqual({ ok: false, reason: "in-progress" });
      await prisma.scan.update({ where: { id: queued.id }, data: { status: "RUNNING" } });
      expect(await scans.rescan(queued.id, alice)).toEqual({ ok: false, reason: "in-progress" });
      expect(await prisma.scan.count({ where: { projectId: project.id } })).toBe(1);

      await prisma.scan.update({ where: { id: queued.id }, data: { status: "COMPLETED" } });
      expect(await scans.rescan(queued.id, bob)).toBeNull();
      expect(await scans.rescan(randomUUID(), alice)).toBeNull();
      expect(await prisma.scan.count({ where: { projectId: project.id } })).toBe(1);
    });
  });
});
