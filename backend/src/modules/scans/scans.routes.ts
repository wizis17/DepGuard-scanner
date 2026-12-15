import { Router } from "express";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import type { OwnershipStore } from "../ownership/ownership-store.js";
import { requireOwner } from "../ownership/require-owner.js";
import { compareScans } from "../history/compare-scans.js";
import type { HistoryStore } from "../history/history-store.js";
import { isFinished } from "../history/scan-history.js";
import type { ScanStore } from "./scan-store.js";

export interface ScansOptions {
  store: ScanStore;
  ownership: OwnershipStore;
  history: HistoryStore;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEEDS_OTHER_SCAN = { field: "with", message: "Choose another scan of this project to compare with." };

/** Guide §15 scan endpoints. Every route needs a session and ownership of :scanId. */
export function createScansRouter({ store, ownership, history }: ScansOptions, tokens: SessionTokens) {
  const router = Router();
  router.use(requireAuth(tokens));
  const owned = requireOwner(ownership, "scan", "scanId");

  router.get("/:scanId/dependencies", owned, async (req, res) => {
    const dependencies = await store.listDependencies(req.params.scanId as string, res.locals.userId!);
    if (!dependencies) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.json({ dependencies });
  });

  // Tracker 11.2: new and resolved findings between two finished scans of the same project (D37).
  router.get("/:scanId/compare", owned, async (req, res) => {
    const scanId = req.params.scanId as string;
    const other = req.query.with;
    if (typeof other !== "string" || !UUID.test(other) || other.toLowerCase() === scanId.toLowerCase()) {
      return void res.status(400).json({ error: "Invalid input", details: [NEEDS_OTHER_SCAN] });
    }
    // The other scan must be the user's AND in the same project; anything else is the same 404 (guide D5).
    const pair = await history.pair(scanId, other, res.locals.userId!);
    if (!pair) return void res.status(404).json({ error: "Not found" });
    if (!isFinished(pair.current.status) || !isFinished(pair.base.status)) {
      return void res.status(409).json({ error: "Both scans must have finished (completed or partial) to compare them." });
    }
    const about = ({ id, status, sourceFileName, createdAt }: typeof pair.current) => ({ id, status, sourceFileName, createdAt });
    res.json({ scan: about(pair.current), base: about(pair.base), ...compareScans(pair.current.snapshot, pair.base.snapshot) });
  });

  return router;
}
