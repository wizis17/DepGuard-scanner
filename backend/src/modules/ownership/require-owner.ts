import type { RequestHandler } from "express";
import type { OwnedResource, OwnershipStore } from "./ownership-store.js";

// Ids are UUIDs (guide D4). Anything else can't exist, so it is not worth a database query.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lets the request through only if `req.params[param]` names a resource owned by the signed-in
 * user. Put it after requireAuth. Anyone else's resource gets the same 404 as a missing one
 * (guide D5), so ids can't be probed. If the check can't run (no user, database error) the
 * request fails with 500 instead of being let through.
 *
 *   router.get("/:projectId", requireAuth(tokens), requireOwner(store, "project", "projectId"), handler)
 */
export function requireOwner(store: OwnershipStore, resource: OwnedResource, param: string): RequestHandler {
  return async (req, res, next) => {
    const userId = res.locals.userId;
    if (!userId) throw new Error(`requireOwner(${resource}) used without requireAuth before it`);

    const id = req.params[param];
    if (typeof id !== "string" || !UUID.test(id) || !(await store.isOwner(resource, id, userId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    next();
  };
}
