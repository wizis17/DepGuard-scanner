import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp, TEST_JWT_SECRET } from "../../test/build-app.js";
import { createSessionTokens } from "./token.js";

const alice = { name: "Alice Dev", email: "alice@example.com", password: "correct-horse-1" };

function sessionCookie(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers["set-cookie"] ?? []);
  return cookies.find((c) => c.startsWith("depguard_session="));
}

async function registered() {
  const built = buildTestApp();
  const agent = request.agent(built.app);
  await agent.post("/api/auth/register").send(alice).expect(201);
  return { ...built, agent };
}

describe("POST /api/auth/register", () => {
  it("creates the account, signs the user in, and never returns the password hash", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post("/api/auth/register").send(alice);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ user: { id: expect.any(String), name: "Alice Dev", email: "alice@example.com" } });
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|passwordHash|correct-horse/);

    const cookie = sessionCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/i); // secureCookies is off in tests (plain http)
  });

  it("stores an argon2id hash, not the password", async () => {
    const { app, users } = buildTestApp();
    await request(app).post("/api/auth/register").send(alice).expect(201);
    const [saved] = [...users.values()];
    expect(saved?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(saved?.passwordHash).not.toContain(alice.password);
  });

  it("normalises the email (trim, lower case) and trims the name", async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post("/api/auth/register")
      .send({ ...alice, name: "  Alice Dev ", email: "  Alice@Example.COM " });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ name: "Alice Dev", email: "alice@example.com" });
  });

  it("returns 409 when the email is already registered, in any letter case", async () => {
    const { app } = buildTestApp();
    await request(app).post("/api/auth/register").send(alice).expect(201);
    const res = await request(app).post("/api/auth/register").send({ ...alice, email: "ALICE@example.com" });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "An account with this email already exists" });
    expect(sessionCookie(res)).toBeUndefined();
  });

  it("returns 400 with a message per field for invalid input", async () => {
    const { app, users } = buildTestApp();
    const res = await request(app)
      .post("/api/auth/register")
      .send({ name: "", email: "not-an-email", password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid input");
    expect(res.body.details).toEqual([
      { field: "name", message: "Enter your name" },
      { field: "email", message: "Enter a valid email address" },
      { field: "password", message: "Password must be at least 8 characters" },
    ]);
    expect(users.size).toBe(0);
  });

  it("rejects passwords longer than 128 characters", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post("/api/auth/register").send({ ...alice, password: "x".repeat(129) });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: "password", message: "Password is too long (128 characters max)" }]);
  });

  it("returns 400 when the body is not JSON", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post("/api/auth/register").set("Content-Type", "text/plain").send("hello");
    expect(res.status).toBe(400);
  });
});

describe("POST /api/auth/login", () => {
  it("signs in with the right password (email in any case)", async () => {
    const { app } = await registered();
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: " ALICE@example.com", password: alice.password });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: "Alice Dev", email: "alice@example.com" });
    expect(sessionCookie(res)).toMatch(/HttpOnly/i);
  });

  it("gives the same 401 to the password form for an account made with GitHub, which has no password (tracker 13.3)", async () => {
    const built = buildTestApp();
    const users = built.options.auth.users;
    await users.create({ name: "Octo Cat", email: "octo@example.com", passwordHash: null, githubId: "42" });

    for (const password of ["anything", "dummy-password-for-timing"]) {
      const res = await request(built.app).post("/api/auth/login").send({ email: "octo@example.com", password });
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Incorrect email or password" });
      expect(sessionCookie(res)).toBeUndefined();
    }
    expect(await users.findByGitHubId("42")).toMatchObject({ email: "octo@example.com" });
  });

  it("gives the same 401 for a wrong password and for an unknown email", async () => {
    const { app } = await registered();
    const wrongPassword = await request(app).post("/api/auth/login").send({ email: alice.email, password: "wrong-password" });
    const unknownEmail = await request(app).post("/api/auth/login").send({ email: "bob@example.com", password: "wrong-password" });

    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Incorrect email or password" });
      expect(sessionCookie(res)).toBeUndefined();
    }
  });

  it("returns 400 when email or password is missing", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post("/api/auth/login").send({ email: alice.email });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid input");
    expect(res.body.details.map((d: { field: string }) => d.field)).toEqual(["password"]);
  });

  it("blocks an IP after too many failed attempts (429), even with the right password", async () => {
    const { app } = buildTestApp({
      auth: { ...buildTestApp().options.auth, loginLimit: 3 },
    });
    await request(app).post("/api/auth/register").send(alice).expect(201);
    for (let i = 0; i < 3; i++) {
      await request(app).post("/api/auth/login").send({ email: alice.email, password: "wrong" }).expect(401);
    }
    const res = await request(app).post("/api/auth/login").send({ email: alice.email, password: alice.password });
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: "Too many attempts. Try again in 15 minutes." });
  });

  it("does not count successful sign-ins toward the limit", async () => {
    const base = buildTestApp().options.auth;
    const { app } = buildTestApp({ auth: { ...base, loginLimit: 2 } });
    await request(app).post("/api/auth/register").send(alice).expect(201);
    for (let i = 0; i < 4; i++) {
      await request(app).post("/api/auth/login").send({ email: alice.email, password: alice.password }).expect(200);
    }
  });
});

describe("GET /api/auth/me", () => {
  it("returns 401 without a session cookie", async () => {
    const { app } = buildTestApp();
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in required" });
  });

  it("returns the signed-in user", async () => {
    const { agent } = await registered();
    const res = await agent.get("/api/auth/me");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { id: expect.any(String), name: "Alice Dev", email: "alice@example.com" } });
  });

  it("returns 401 for a forged or tampered cookie", async () => {
    const { app } = await registered();
    const forged = await createSessionTokens("attacker-secret-that-is-32-chars-long!!").sign("any-id");
    for (const value of [forged, "garbage"]) {
      const res = await request(app).get("/api/auth/me").set("Cookie", `depguard_session=${value}`);
      expect(res.status).toBe(401);
    }
  });

  it("returns 401 and clears the cookie when the user no longer exists", async () => {
    const { app } = buildTestApp();
    const token = await createSessionTokens(TEST_JWT_SECRET).sign("deleted-user-id");
    const res = await request(app).get("/api/auth/me").set("Cookie", `depguard_session=${token}`);
    expect(res.status).toBe(401);
    expect(sessionCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe("POST /api/auth/logout", () => {
  it("clears the session cookie and returns 204", async () => {
    const { agent } = await registered();
    const res = await agent.post("/api/auth/logout");
    expect(res.status).toBe(204);
    expect(sessionCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
    await agent.get("/api/auth/me").expect(401);
  });

  it("returns 401 when not signed in", async () => {
    const { app } = buildTestApp();
    await request(app).post("/api/auth/logout").expect(401);
  });
});

describe("cookie security in production", () => {
  it("marks the session cookie Secure when secureCookies is on", async () => {
    const base = buildTestApp().options.auth;
    const { app } = buildTestApp({ auth: { ...base, secureCookies: true } });
    const res = await request(app).post("/api/auth/register").send(alice);
    expect(sessionCookie(res)).toMatch(/; Secure/i);
  });
});
