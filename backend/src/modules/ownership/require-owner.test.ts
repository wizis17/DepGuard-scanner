import cookieParser from "cookie-parser";
import express, { type ErrorRequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createMemoryOwnershipStore } from "../../test/memory-ownership-store.js";
import { requireAuth } from "../auth/require-auth.js";
import { createSessionTokens } from "../auth/token.js";
import type { OwnedResource, OwnershipStore } from "./ownership-store.js";
import { requireOwner } from "./require-owner.js";

const tokens = createSessionTokens("ownership-test-secret-at-least-32-chars");
const ALICE = "a11ce000-0000-4000-8000-000000000001";
const BOB = "b0b00000-0000-4000-8000-000000000002";
const ALICE_PROJECT = "11111111-1111-4111-8111-111111111111";
const ALICE_SCAN = "22222222-2222-4222-8222-222222222222";
const ALICE_FINDING = "33333333-3333-4333-8333-333333333333";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";

const routes: { resource: OwnedResource; path: string; id: string }[] = [
  { resource: "project", path: "/api/projects/:projectId", id: ALICE_PROJECT },
  { resource: "scan", path: "/api/scans/:scanId", id: ALICE_SCAN },
  { resource: "finding", path: "/api/findings/:findingId", id: ALICE_FINDING },
];
const urlFor = (path: string, id: string) => path.replace(/:\w+/, id);
const paramOf = (path: string) => path.split(":")[1]!;

/** A small app with the three owned routes, each behind requireAuth + requireOwner. */
function buildApp(store: OwnershipStore) {
  const app = express();
  app.use(cookieParser());
  for (const { resource, path } of routes) {
    app.get(path, requireAuth(tokens), requireOwner(store, resource, paramOf(path)), (req, res) => {
      res.json({ ok: true, id: req.params[paramOf(path)] });
    });
  }
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  const errorHandler: ErrorRequestHandler = (_err, _req, res, _next) => {
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(errorHandler);
  return app;
}

function aliceOwnsEverything() {
  const memory = createMemoryOwnershipStore();
  memory.add("project", ALICE_PROJECT, ALICE);
  memory.add("scan", ALICE_SCAN, ALICE);
  memory.add("finding", ALICE_FINDING, ALICE);
  return memory.store;
}

async function cookieFor(userId: string) {
  return `depguard_session=${await tokens.sign(userId)}`;
}

describe.each(routes)("requireOwner on $path", ({ path, id }) => {
  it("lets the owner through", async () => {
    const app = buildApp(aliceOwnsEverything());
    const res = await request(app).get(urlFor(path, id)).set("Cookie", await cookieFor(ALICE));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, id });
  });

  it("answers another user exactly as if the id did not exist (404, not 403)", async () => {
    const app = buildApp(aliceOwnsEverything());
    const bobCookie = await cookieFor(BOB);

    const someoneElses = await request(app).get(urlFor(path, id)).set("Cookie", bobCookie);
    const missing = await request(app).get(urlFor(path, UNKNOWN)).set("Cookie", bobCookie);

    expect(someoneElses.status).toBe(404);
    expect(someoneElses.body).toEqual({ error: "Not found" });
    expect(someoneElses.body).toEqual(missing.body);
    expect(someoneElses.status).toBe(missing.status);
  });

  it("asks for sign-in first when there is no session", async () => {
    const app = buildApp(aliceOwnsEverything());
    const res = await request(app).get(urlFor(path, id));
    expect(res.status).toBe(401);
  });
});

describe("requireOwner details", () => {
  it("passes the resource type, id and signed-in user to the store", async () => {
    const isOwner = vi.fn(async () => true);
    const app = buildApp({ isOwner });
    await request(app).get(`/api/scans/${ALICE_SCAN}`).set("Cookie", await cookieFor(ALICE)).expect(200);
    expect(isOwner).toHaveBeenCalledWith("scan", ALICE_SCAN, ALICE);
  });

  it("returns 404 for an id that is not a UUID, without asking the database", async () => {
    const isOwner = vi.fn(async () => true);
    const app = buildApp({ isOwner });
    for (const bad of ["123", "not-a-uuid", `${ALICE_PROJECT}x`, "' OR 1=1 --"]) {
      const res = await request(app)
        .get(`/api/projects/${encodeURIComponent(bad)}`)
        .set("Cookie", await cookieFor(ALICE));
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found" });
    }
    expect(isOwner).not.toHaveBeenCalled();
  });

  it("fails closed with 500 when the ownership check itself fails", async () => {
    const app = buildApp({
      isOwner: async () => {
        throw new Error("database down");
      },
    });
    const res = await request(app).get(`/api/projects/${ALICE_PROJECT}`).set("Cookie", await cookieFor(ALICE));
    expect(res.status).toBe(500);
    expect(res.body).not.toHaveProperty("ok");
  });

  it("fails closed with 500 when used without requireAuth (a wiring mistake)", async () => {
    const app = express();
    app.get("/api/projects/:projectId", requireOwner({ isOwner: async () => true }, "project", "projectId"), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(((_err, _req, res, _next) => {
      res.status(500).json({ error: "Internal server error" });
    }) satisfies ErrorRequestHandler);

    const res = await request(app).get(`/api/projects/${ALICE_PROJECT}`);
    expect(res.status).toBe(500);
  });
});
