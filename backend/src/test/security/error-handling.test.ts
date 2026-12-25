import { format } from "node:util";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTestApp } from "../build-app.js";
import { aliceAndBob } from "../signed-in-users.js";

const PASSWORD = "a-secret-password";

/** What the server wrote to its log, as the terminal shows it. */
let logged: string;
beforeEach(() => {
  logged = "";
  vi.spyOn(console, "error").mockImplementation((...args) => void (logged += `${format(...args)}\n`));
});
afterEach(() => void vi.restoreAllMocks());

const login = (body: string, type = "application/json") => request(buildTestApp().app).post("/api/auth/login").set("Content-Type", type).send(body);

describe("requests DepGuard can't read are the sender's mistake, not a server error (tracker 14.3)", () => {
  it("answers 400 for broken JSON, and doesn't write the body, with its password, to the log", async () => {
    const res = await login(`{"email":"alice@example.com","password":"${PASSWORD}",}`);

    expect([res.status, res.body]).toEqual([400, { error: "Invalid input", details: [{ field: "body", message: "This request isn't valid JSON." }] }]);
    expect(logged).not.toContain(PASSWORD);
  });

  it("answers 413 for a body over 1 MB", async () => {
    const res = await login(JSON.stringify({ email: "a".repeat(1_100_000) }));
    expect([res.status, res.body]).toEqual([413, { error: "Request too large" }]);
  });

  it("answers 415 for a text encoding it doesn't know", async () => {
    const res = await login("{}", "application/json; charset=nope");
    expect([res.status, res.body]).toEqual([415, { error: "Bad request" }]);
  });

  it("answers 400 for an address that can't be decoded", async () => {
    const { alice } = await aliceAndBob();
    const res = await alice.get("/api/projects/%E0%A4%A");
    expect([res.status, res.body]).toEqual([400, { error: "Bad request" }]);
  });
});

describe("a failure inside the server (tracker 14.3)", () => {
  const broken = () => {
    const { options } = buildTestApp();
    const users = {
      ...options.auth.users,
      findByEmail: async () => {
        throw new Error("connect ECONNREFUSED 127.0.0.1:5433 user=depguard");
      },
    };
    return request(buildTestApp({ auth: { ...options.auth, users } }).app).post("/api/auth/login").send({ email: "alice@example.com", password: PASSWORD });
  };

  it("tells the person nothing about the inside: no message, no stack, no address", async () => {
    const res = await broken();
    expect([res.status, res.body]).toEqual([500, { error: "Internal server error" }]);
  });

  it("writes the cause to the log, without the password that was sent", async () => {
    await broken();
    expect(logged).toContain("ECONNREFUSED");
    expect(logged).not.toContain(PASSWORD);
  });
});
