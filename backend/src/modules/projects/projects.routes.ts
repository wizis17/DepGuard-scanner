import { Router } from "express";
import { z } from "zod";
import { invalidInput } from "../../http/invalid-input.js";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import type { OwnershipStore } from "../ownership/ownership-store.js";
import { requireOwner } from "../ownership/require-owner.js";
import type { ProjectChanges, ProjectStore } from "./project-store.js";

export interface ProjectsOptions {
  store: ProjectStore;
  ownership: OwnershipStore;
}

const name = z.string().trim().min(1, "Enter a project name").max(100, "Name is too long (100 characters max)");

// "" and "   " mean "no description" and are stored as null.
const description = z
  .string()
  .trim()
  .max(500, "Description is too long (500 characters max)")
  .transform((text) => text || null);

const CreateBody = z.object({
  name,
  description: description.nullish().transform((text) => text ?? null),
});

const UpdateBody = z
  .object({ name: name.optional(), description: description.nullable().optional() })
  .refine((body) => body.name !== undefined || body.description !== undefined, {
    message: "Send a new name or description",
  });

/** Guide §15 project endpoints. Every route needs a session; :projectId routes also ownership. */
export function createProjectsRouter({ store, ownership }: ProjectsOptions, tokens: SessionTokens) {
  const router = Router();
  router.use(requireAuth(tokens));
  const owned = requireOwner(ownership, "project", "projectId");

  router.get("/", async (_req, res) => {
    res.json({ projects: await store.listForUser(res.locals.userId!) });
  });

  router.post("/", async (req, res) => {
    const parsed = CreateBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalidInput(res, parsed.error);
    res.status(201).json({ project: await store.create(res.locals.userId!, parsed.data) });
  });

  router.get("/:projectId", owned, async (req, res) => {
    const project = await store.get(req.params.projectId as string, res.locals.userId!);
    if (!project) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.json({ project });
  });

  router.patch("/:projectId", owned, async (req, res) => {
    const parsed = UpdateBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalidInput(res, parsed.error);
    const changes: ProjectChanges = {};
    if (parsed.data.name !== undefined) changes.name = parsed.data.name;
    if (parsed.data.description !== undefined) changes.description = parsed.data.description;

    const project = await store.update(req.params.projectId as string, res.locals.userId!, changes);
    if (!project) return void res.status(404).json({ error: "Not found" });
    res.json({ project });
  });

  router.delete("/:projectId", owned, async (req, res) => {
    const deleted = await store.delete(req.params.projectId as string, res.locals.userId!);
    if (!deleted) return void res.status(404).json({ error: "Not found" });
    res.status(204).end();
  });

  return router;
}
