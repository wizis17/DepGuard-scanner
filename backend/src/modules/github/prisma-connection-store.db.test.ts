import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { connectTestDb, testDatabaseUrl } from "../../test/test-db.js";
import type { ConnectionStore } from "./connection-store.js";
import { createPrismaConnectionStore } from "./prisma-connection-store.js";
import { createSecretBox } from "./secret-box.js";

const url = testDatabaseUrl();

// The token is encrypted on its way into PostgreSQL, so that is checked on the real table.
describe.skipIf(!url)("Prisma GitHub connection store (real database, tracker 13.4)", () => {
  let prisma: PrismaClient;
  let store: ConnectionStore;
  let alice: string;
  const connection = { githubUserId: "42", login: "alice", token: "gho_plain_token_value" };

  beforeAll(async () => {
    prisma = connectTestDb(url!);
    store = createPrismaConnectionStore(prisma, createSecretBox(randomBytes(32)));
    const tag = randomUUID().slice(0, 8);
    alice = (await prisma.user.create({ data: { name: "alice", email: `alice-${tag}@example.test`, passwordHash: "not-a-real-hash" } })).id;
  });

  beforeEach(async () => {
    await prisma.gitHubConnection.deleteMany({ where: { userId: alice } });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { id: alice } });
    await prisma.$disconnect();
  });

  it("saves a connection and reads it back", async () => {
    await store.save(alice, connection);
    expect(await store.get(alice)).toEqual(connection);
  });

  it("never stores the token as plain text", async () => {
    await store.save(alice, connection);
    const row = await prisma.gitHubConnection.findUniqueOrThrow({ where: { userId: alice } });
    expect(row.tokenCiphertext).not.toContain(connection.token);
    expect(row.tokenCiphertext.startsWith("v1.")).toBe(true);
  });

  it("replaces the connection when the user connects again", async () => {
    await store.save(alice, connection);
    await store.save(alice, { githubUserId: "43", login: "alice2", token: "gho_new" });

    expect(await store.get(alice)).toEqual({ githubUserId: "43", login: "alice2", token: "gho_new" });
    expect(await prisma.gitHubConnection.count({ where: { userId: alice } })).toBe(1);
  });

  it("answers null for a user with no connection", async () => {
    expect(await store.get(alice)).toBeNull();
  });

  it("removes the connection once", async () => {
    await store.save(alice, connection);
    expect(await store.remove(alice)).toBe(true);
    expect(await store.remove(alice)).toBe(false);
    expect(await store.get(alice)).toBeNull();
  });

  it("treats a token it can't open (key changed, row damaged) as not connected, and removes it", async () => {
    const otherKey = createPrismaConnectionStore(prisma, createSecretBox(randomBytes(32)));
    await otherKey.save(alice, connection);
    const quiet = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await store.get(alice)).toBeNull();

    expect(await prisma.gitHubConnection.count({ where: { userId: alice } })).toBe(0);
    expect(quiet.mock.calls.flat().join(" ")).not.toContain(connection.token);
    quiet.mockRestore();
  });

  it("goes away with the user", async () => {
    const tag = randomUUID().slice(0, 8);
    const carol = (await prisma.user.create({ data: { name: "carol", email: `carol-${tag}@example.test`, passwordHash: "x" } })).id;
    await store.save(carol, connection);

    await prisma.user.delete({ where: { id: carol } });

    expect(await prisma.gitHubConnection.count({ where: { userId: carol } })).toBe(0);
  });
});
