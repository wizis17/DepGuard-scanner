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
});
