import { Router } from "express";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import { requireOwner } from "../ownership/require-owner.js";
import type { ScansOptions } from "./scans.routes.js";

/** Guide §15 finding endpoints (tracker 12.2). Every route needs a session and ownership of :findingId. */
export function createFindingsRouter({ store, ownership }: Pick<ScansOptions, "store" | "ownership">, tokens: SessionTokens) {
  const router = Router();
  router.use(requireAuth(tokens));

  router.get("/:findingId", requireOwner(ownership, "finding", "findingId"), async (req, res) => {
    const finding = await store.getFinding(req.params.findingId as string, res.locals.userId!);
    if (!finding) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.json({ finding });
  });

  return router;
}
