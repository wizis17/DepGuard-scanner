import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../test/build-app.js";
import { aliceAndBob, createProject } from "../../test/signed-in-users.js";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";

describe("projects require sign-in", () => {
  it.each([
    ["get", "/api/projects"],
    ["post", "/api/projects"],
    ["get", `/api/projects/${UNKNOWN_ID}`],
    ["patch", `/api/projects/${UNKNOWN_ID}`],
    ["delete", `/api/projects/${UNKNOWN_ID}`],
  ] as const)("%s %s returns 401 without a session", async (method, url) => {
    const { app } = buildTestApp();
    const res = await request(app)[method](url).send({ name: "x" });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in required" });
  });
});

describe("POST /api/projects", () => {
  it("creates a project for the signed-in user", async () => {
    const { alice } = await aliceAndBob();
    const res = await alice.post("/api/projects").send({ name: "  shop-api ", description: " Orders and payments API " });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      project: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: "shop-api",
        description: "Orders and payments API",
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        lastScanAt: null,
        linkedRepo: null,
      },
    });
  });

  it("stores an empty or missing description as null", async () => {
    const { alice } = await aliceAndBob();
    expect((await createProject(alice, { name: "a", description: "   " })).description).toBeNull();
    expect((await createProject(alice, { name: "b" })).description).toBeNull();
  });

  it("returns 400 with a message per field", async () => {
    const { alice } = await aliceAndBob();
    const res = await alice.post("/api/projects").send({ name: "  ", description: "x".repeat(501) });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "Invalid input",
      details: [
        { field: "name", message: "Enter a project name" },
        { field: "description", message: "Description is too long (500 characters max)" },
      ],
    });
  });

  it("rejects names over 100 characters", async () => {
    const { alice } = await aliceAndBob();
    const res = await alice.post("/api/projects").send({ name: "x".repeat(101) });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: "name", message: "Name is too long (100 characters max)" }]);
  });
});

describe("A project's linked repo (tracker 13.5)", () => {
  it("lists the repo, branch and lockfile of the newest scan when it came from GitHub", async () => {
    const { alice, projects } = await aliceAndBob();
    const project = await createProject(alice, { name: "shop" });
    const aliceId = (await alice.get("/api/auth/me")).body.user.id as string;
    await projects.store.addScan(project.id, aliceId, {
      sourceFileName: "package-lock.json",
      dependencies: [],
      source: { repo: "octo/shop", ref: "main", commit: "b".repeat(40) },
    });

    const res = await alice.get("/api/projects").expect(200);

    expect(res.body.projects[0].linkedRepo).toEqual({ repo: "octo/shop", ref: "main", path: "package-lock.json" });
  });

  it("isn't linked once a newer scan was uploaded by hand", async () => {
    const { alice, projects } = await aliceAndBob();
    const project = await createProject(alice, { name: "shop" });
    const aliceId = (await alice.get("/api/auth/me")).body.user.id as string;
    const source = { repo: "octo/shop", ref: "main", commit: "b".repeat(40) };
    await projects.store.addScan(project.id, aliceId, { sourceFileName: "package-lock.json", dependencies: [], source });
    await projects.store.addScan(project.id, aliceId, { sourceFileName: "package-lock.json", dependencies: [] });

    const res = await alice.get("/api/projects").expect(200);

    expect(res.body.projects[0].linkedRepo).toBeNull();
  });
});

describe("GET /api/projects", () => {
  it("lists only the signed-in user's projects, most recently changed first", async () => {
    const { alice, bob } = await aliceAndBob();
    await createProject(alice, { name: "first" });
    await createProject(bob, { name: "bobs-project" });
    const second = await createProject(alice, { name: "second" });

    const res = await alice.get("/api/projects");

    expect(res.status).toBe(200);
    expect(res.body.projects.map((p: { name: string }) => p.name)).toEqual(["second", "first"]);
    expect(res.body.projects[0]).toMatchObject({ id: second.id, lastScanAt: null });
  });

  it("returns an empty list for a new user", async () => {
    const { bob } = await aliceAndBob();
    const res = await bob.get("/api/projects");
    expect(res.body).toEqual({ projects: [] });
  });
});

describe("GET /api/projects/:projectId", () => {
  it("returns the project with its scan history", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice, { name: "shop-api", description: "Orders" });

    const res = await alice.get(`/api/projects/${project.id}`);

    expect(res.status).toBe(200);
    expect(res.body.project).toMatchObject({ id: project.id, name: "shop-api", description: "Orders", scans: [] });
  });

  it("gives another user the same 404 as a project that does not exist", async () => {
    const { alice, bob } = await aliceAndBob();
    const project = await createProject(alice);

    const someoneElses = await bob.get(`/api/projects/${project.id}`);
    const missing = await bob.get(`/api/projects/${UNKNOWN_ID}`);

    expect(someoneElses.status).toBe(404);
    expect(someoneElses.body).toEqual({ error: "Not found" });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(someoneElses.body);
  });

  it("returns 404 for an id that is not a UUID", async () => {
    const { alice } = await aliceAndBob();
    await alice.get("/api/projects/shop-api").expect(404);
  });
});

describe("PATCH /api/projects/:projectId", () => {
  it("renames the project and updates the description", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice, { name: "shop-api", description: "Orders" });

    const res = await alice.patch(`/api/projects/${project.id}`).send({ name: "shop-api-v2", description: "New text" });

    expect(res.status).toBe(200);
    expect(res.body.project).toMatchObject({ id: project.id, name: "shop-api-v2", description: "New text" });
    expect((await alice.get(`/api/projects/${project.id}`)).body.project.name).toBe("shop-api-v2");
  });

  it("changes only the fields that are sent, and clears the description with null or an empty string", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice, { name: "shop-api", description: "Orders" });

    const onlyDescription = await alice.patch(`/api/projects/${project.id}`).send({ description: "Payments" });
    expect(onlyDescription.body.project).toMatchObject({ name: "shop-api", description: "Payments" });

    for (const cleared of [null, ""]) {
      const res = await alice.patch(`/api/projects/${project.id}`).send({ description: cleared });
      expect(res.body.project).toMatchObject({ name: "shop-api", description: null });
    }
  });

  it("returns 400 when there is nothing to change or the name is empty", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);

    const nothing = await alice.patch(`/api/projects/${project.id}`).send({});
    expect(nothing.status).toBe(400);
    expect(nothing.body.details).toEqual([{ field: "body", message: "Send a new name or description" }]);

    const emptyName = await alice.patch(`/api/projects/${project.id}`).send({ name: "" });
    expect(emptyName.status).toBe(400);
    expect(emptyName.body.details).toEqual([{ field: "name", message: "Enter a project name" }]);
  });

  it("does not let another user change the project", async () => {
    const { alice, bob } = await aliceAndBob();
    const project = await createProject(alice, { name: "shop-api" });

    const res = await bob.patch(`/api/projects/${project.id}`).send({ name: "hacked" });

    expect(res.status).toBe(404);
    expect((await alice.get(`/api/projects/${project.id}`)).body.project.name).toBe("shop-api");
  });
});

describe("DELETE /api/projects/:projectId", () => {
  it("deletes the project", async () => {
    const { alice } = await aliceAndBob();
    const project = await createProject(alice);

    await alice.delete(`/api/projects/${project.id}`).expect(204);

    await alice.get(`/api/projects/${project.id}`).expect(404);
    expect((await alice.get("/api/projects")).body.projects).toEqual([]);
  });

  it("does not let another user delete the project", async () => {
    const { alice, bob } = await aliceAndBob();
    const project = await createProject(alice);

    await bob.delete(`/api/projects/${project.id}`).expect(404);

    await alice.get(`/api/projects/${project.id}`).expect(200);
  });
});
