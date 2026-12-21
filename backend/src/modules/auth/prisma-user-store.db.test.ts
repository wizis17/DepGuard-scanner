import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import { createPrismaUserStore } from "./prisma-user-store.js";
import type { UserStore } from "./user-store.js";

const url = testDatabaseUrl();

// Tracker 13.3 (D48): accounts made with GitHub have no password and a unique GitHub id.
describe.skipIf(!url)("Prisma user store: GitHub accounts (real database)", () => {
  let prisma: PrismaClient;
  let users: UserStore;
  const tag = randomUUID().slice(0, 8);
  const email = (name: string) => `${name}-${tag}@example.test`;

  beforeAll(() => {
    prisma = connectTestDb(url!);
    users = createPrismaUserStore(prisma);
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${tag}@example.test` } } });
    await prisma.$disconnect();
  });

  it("stores an account with no password and finds it by its GitHub id", async () => {
    const created = await users.create({ name: "Octo Cat", email: email("octo"), passwordHash: null, githubId: `gh-${tag}` });

    expect(await users.findByGitHubId(`gh-${tag}`)).toEqual({ id: created.id, name: "Octo Cat", email: email("octo") });
    expect(await users.findByEmail(email("octo"))).toMatchObject({ id: created.id, passwordHash: null });
    expect(await users.findByGitHubId(`missing-${tag}`)).toBeNull();
  });

  it("refuses a second account with the same GitHub id", async () => {
    await users.create({ name: "First", email: email("first"), passwordHash: null, githubId: `dup-${tag}` });

    await expect(users.create({ name: "Second", email: email("second"), passwordHash: null, githubId: `dup-${tag}` })).rejects.toThrow();
  });
});
