import { Router } from "express";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import type { OwnershipStore } from "../ownership/ownership-store.js";
import { requireOwner } from "../ownership/require-owner.js";
import type { ScanStore } from "./scan-store.js";

export interface ScansOptions {
  store: ScanStore;
  ownership: OwnershipStore;
}

/** Guide §15 scan endpoints. Every route needs a session and ownership of :scanId. */
export function createScansRouter({ store, ownership }: ScansOptions, tokens: SessionTokens) {
  const router = Router();
  router.use(requireAuth(tokens));
  const owned = requireOwner(ownership, "scan", "scanId");

  router.get("/:scanId/dependencies", owned, async (req, res) => {
    const dependencies = await store.listDependencies(req.params.scanId as string, res.locals.userId!);
    if (!dependencies) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.json({ dependencies });
  });

  return router;
}
