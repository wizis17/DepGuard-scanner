import { Router } from "express";
import { z } from "zod";
import { invalidInput, sendInvalid } from "../../http/invalid-input.js";
import { isStorable, UNSTORABLE_TEXT } from "../../http/storable.js";
import { MAX_UPLOAD_BYTES } from "../scan-files/json-file.js";
import { readScanFiles } from "../scan-files/read-scan-files.js";
import { replyAfterBody } from "../scan-files/reply-after-body.js";
import { displayFileName, receiveUpload, type UploadedFiles } from "../scan-files/receive-upload.js";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import type { HistoryStore } from "../history/history-store.js";
import type { OwnershipStore } from "../ownership/ownership-store.js";
import { requireOwner } from "../ownership/require-owner.js";
import type { ScanLimit } from "../scans/scan-limit.js";
import type { ProjectChanges, ProjectStore } from "./project-store.js";

export interface ProjectsOptions {
  store: ProjectStore;
  ownership: OwnershipStore;
  /** Scan history with the changes between scans (tracker 11.2). */
  history: HistoryStore;
  /** Starts a queued scan in the background (D36). Returns at once and never throws; the run reports its own errors. */
  startScan: (scanId: string) => void;
}

const name = z.string().trim().min(1, "Enter a project name").max(100, "Name is too long (100 characters max)").refine(isStorable, UNSTORABLE_TEXT);

// "" and "   " mean "no description" and are stored as null.
const description = z
  .string()
  .trim()
  .max(500, "Description is too long (500 characters max)")
  .refine(isStorable, UNSTORABLE_TEXT)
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
export function createProjectsRouter(
  { store, ownership, history, startScan, scanLimit }: ProjectsOptions & { scanLimit: ScanLimit },
  tokens: SessionTokens,
) {
  const router = Router();
  // Before requireAuth, so a 401 or 404 to an upload isn't lost to a dropped connection.
  // Two files of 5 MB plus multipart headers; anything bigger is cut off.
  router.post("/:projectId/scans", replyAfterBody(2 * MAX_UPLOAD_BYTES + 64 * 1024));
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

  // Tracker 11.2: the history table, with what changed since the previous finished scan (wireframe 8).
  router.get("/:projectId/history", owned, async (req, res) => {
    const scans = await history.history(req.params.projectId as string, res.locals.userId!);
    if (!scans) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.json({ scans });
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

  // Upload (tracker 6.2). Ownership and the hourly limit are checked before the body is read. Files that fail
  // the checks get 400/413 and never create a scan (guide §10).
  router.post("/:projectId/scans", owned, scanLimit.count, receiveUpload(), async (req, res) => {
    const files = (req.files ?? {}) as UploadedFiles;
    const lockfile = files.lockfile?.[0];

    // Tracker 7.1: the packages are read now and saved with the scan. The file itself is never
    // stored. The scan stays PENDING ("Queued") until the OSV lookup reads these rows (week 9).
    const read = readScanFiles(lockfile, files.manifest?.[0]);
    if (!read.ok || !lockfile) return sendInvalid(res, read.ok ? [] : read.problems);
    const { dependencies, skipped } = read.parsed;
    const warnings = read.warnings;
    const scan = await store.addScan(req.params.projectId as string, res.locals.userId!, {
      sourceFileName: displayFileName(lockfile.originalname),
      dependencies,
      // Kept with the scan: skipped entries make the finished scan PARTIAL (tracker 9.3).
      skipped,
      warnings,
    });
    if (!scan) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.status(202).json({
      scan,
      inventory: {
        packages: dependencies.length,
        direct: dependencies.filter((dependency) => dependency.isDirect).length,
        // Entries that can't be checked are reported, never hidden (guide D8).
        skipped,
      },
      warnings,
    });
    // After the 202 is on its way: the browser follows the scan's status on the project page.
    startScan(scan.id);
  });

  return router;
}
