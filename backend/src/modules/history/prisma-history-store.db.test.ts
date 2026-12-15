import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import type { HistoryStore } from "./history-store.js";
import { createPrismaHistoryStore } from "./prisma-history-store.js";

const url = testDatabaseUrl();

describe.skipIf(!url)("Prisma history store (real database)", () => {
  let prisma: PrismaClient;
  let store: HistoryStore;
  let alice: string;
  let bob: string;
  const tag = randomUUID().slice(0, 8);
  const advisory = (n: string) => `TEST-${tag}-${n}`;

  /** A finished scan with the given packages ("name@version", "!" = unchecked) and findings ([package, advisory]). */
  async function scanWith(
    projectId: string,
    day: number,
    status: "COMPLETED" | "PARTIAL" | "FAILED" | "PENDING",
    pkgs: string[],
    findings: [string, string][] = [],
  ) {
    const scan = await prisma.scan.create({
      data: { projectId, sourceFileName: "package-lock.json", status, createdAt: new Date(Date.UTC(2026, 10, day)) },
    });
    const ids = new Map<string, string>();
    for (const spec of pkgs) {
      const [name, version] = spec.replace(/!$/, "").split("@") as [string, string];
      const dependency = await prisma.dependency.create({
        data: { scanId: scan.id, packageName: name, version, isDirect: true, uncheckedReason: spec.endsWith("!") ? "OSV answered HTTP 503" : null },
      });
      ids.set(name, dependency.id);
    }
    for (const [name, n] of findings) {
      const vulnerability = await prisma.vulnerability.upsert({
        where: { osvId: advisory(n) },
        create: { osvId: advisory(n), severity: "HIGH", summary: `Advisory ${n}`, record: { id: advisory(n) } },
        update: {},
      });
      await prisma.scanFinding.create({ data: { scanId: scan.id, dependencyId: ids.get(name)!, vulnerabilityId: vulnerability.id } });
    }
    return scan.id;
  }

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    store = createPrismaHistoryStore(prisma);
    const user = (name: string) => prisma.user.create({ data: { name, email: `${name}-${tag}@example.test`, passwordHash: "not-a-real-hash" } });
    alice = (await user("alice")).id;
    bob = (await user("bob")).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { id: { in: [alice, bob].filter(Boolean) } } }); // projects, scans, findings go with them
    await prisma.vulnerability.deleteMany({ where: { osvId: { startsWith: `TEST-${tag}` } } });
    await prisma.$disconnect();
  });

  const newProject = async (userId: string) => (await prisma.project.create({ data: { userId, name: "shop-api" } })).id;

  it("gives the project's scans newest first, with counts and the changes since the previous finished scan", async () => {
    const projectId = await newProject(alice);
    const first = await scanWith(projectId, 1, "COMPLETED", ["lodash@4.17.20", "ms@2.0.0"], [["lodash", "a"], ["ms", "m"]]);
    const failed = await scanWith(projectId, 2, "FAILED", []);
    const latest = await scanWith(projectId, 3, "PARTIAL", ["lodash@4.17.21", "ms@2.0.0!", "qs@6.5.2"], [["qs", "q"]]);

    const rows = await store.history(projectId, alice);

    expect(rows).toEqual([
      expect.objectContaining({
        id: latest,
        status: "PARTIAL",
        packageCount: 3,
        findingCount: 1,
        uncheckedCount: 1,
        previousScanId: first,
        sincePrevious: { new: 1, resolved: 1, notChecked: 1 },
      }),
      expect.objectContaining({ id: failed, status: "FAILED", previousScanId: null, sincePrevious: null }),
      expect.objectContaining({ id: first, packageCount: 2, findingCount: 2, previousScanId: null, sincePrevious: null }),
    ]);
  });

  it("gives nothing for another user's project or an unknown one", async () => {
    const projectId = await newProject(alice);
    expect(await store.history(projectId, bob)).toBeNull();
    expect(await store.history(randomUUID(), alice)).toBeNull();
  });

  it("loads two scans of the same project with their packages and findings, for the comparison", async () => {
    const projectId = await newProject(alice);
    const before = await scanWith(projectId, 1, "COMPLETED", ["minimatch@3.0.4"], [["minimatch", "f"]]);
    const after = await scanWith(projectId, 2, "PARTIAL", ["minimatch@3.1.2", "ms@2.0.0!"]);

    const pair = await store.pair(after, before, alice);

    expect(pair?.current).toMatchObject({ id: after, status: "PARTIAL", createdAt: new Date(Date.UTC(2026, 10, 2)) });
    expect(pair?.current.snapshot.packages).toEqual(
      expect.arrayContaining([
        { name: "minimatch", version: "3.1.2", unchecked: false },
        { name: "ms", version: "2.0.0", unchecked: true },
      ]),
    );
    expect(pair?.base).toMatchObject({ id: before, status: "COMPLETED" });
    expect(pair?.base.snapshot.findings).toEqual([
      { packageName: "minimatch", version: "3.0.4", osvId: advisory("f"), severity: "HIGH", summary: "Advisory f" },
    ]);
  });

  it("refuses two scans from different projects, someone else's scan, or an unknown one", async () => {
    const mine = await scanWith(await newProject(alice), 1, "COMPLETED", []);
    const myOtherProject = await scanWith(await newProject(alice), 1, "COMPLETED", []);
    const bobs = await scanWith(await newProject(bob), 1, "COMPLETED", []);

    expect(await store.pair(mine, myOtherProject, alice)).toBeNull();
    expect(await store.pair(mine, bobs, alice)).toBeNull();
    expect(await store.pair(mine, randomUUID(), alice)).toBeNull();
    expect(await store.pair(bobs, bobs, alice)).toBeNull();
  });
});
