import request from "supertest";
import { buildTestApp } from "./build-app.js";

/** One app, two signed-in users. */
export async function aliceAndBob(limits: Parameters<typeof buildTestApp>[1] = {}) {
  const built = buildTestApp({}, limits);
  const alice = request.agent(built.app);
  const bob = request.agent(built.app);
  await alice.post("/api/auth/register").send({ name: "Alice", email: "alice@example.com", password: "alice-password" }).expect(201);
  await bob.post("/api/auth/register").send({ name: "Bob", email: "bob@example.com", password: "bob-password-1" }).expect(201);
  return { ...built, alice, bob };
}

export async function createProject(agent: request.Agent, body: object = { name: "shop-api" }) {
  const res = await agent.post("/api/projects").send(body).expect(201);
  return res.body.project as { id: string; name: string; description: string | null };
}
