import { Router } from "express";
import { z } from "zod";
import { invalidInput, sendInvalid, type FieldProblem } from "../../http/invalid-input.js";
import { checkScanFile, LOCKFILE_V1_NEEDS_MANIFEST } from "../scan-files/check-file.js";
import { MAX_UPLOAD_BYTES } from "../scan-files/json-file.js";
import { replyAfterBody } from "../scan-files/reply-after-body.js";
import { displayFileName, receiveUpload, type UploadedFiles } from "../scan-files/receive-upload.js";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import type { HistoryStore } from "../history/history-store.js";
import type { OwnershipStore } from "../ownership/ownership-store.js";
import { requireOwner } from "../ownership/require-owner.js";
import { LockfileParseError, readLockfile, type ParsedLockfile } from "../parser/lockfile.js";
import { compareWithManifest } from "../parser/manifest-check.js";
import type { ProjectChanges, ProjectStore } from "./project-store.js";

export interface ProjectsOptions {
  store: ProjectStore;
  ownership: OwnershipStore;
  /** Scan history with the changes between scans (tracker 11.2). */
  history: HistoryStore;
  /** Starts a queued scan in the background (D36). Returns at once and never throws; the run reports its own errors. */
  startScan: (scanId: string) => void;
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
export function createProjectsRouter({ store, ownership, history, startScan }: ProjectsOptions, tokens: SessionTokens) {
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

  // Upload (tracker 6.2). Ownership is checked before the body is read. Files that fail
  // the checks get 400/413 and never create a scan (guide §10).
  router.post("/:projectId/scans", owned, receiveUpload(), async (req, res) => {
    const files = (req.files ?? {}) as UploadedFiles;
    const lockfile = files.lockfile?.[0];
    const manifest = files.manifest?.[0];

    const problems: FieldProblem[] = [];
    const lockfileCheck = lockfile ? checkScanFile("lockfile", lockfile) : undefined;
    if (!lockfileCheck) {
      problems.push({ field: "lockfile", message: "Choose your package-lock.json file." });
    } else if (!lockfileCheck.ok) {
      problems.push({ field: "lockfile", message: lockfileCheck.message });
    }
    const manifestCheck = manifest ? checkScanFile("manifest", manifest) : undefined;
    if (manifestCheck && !manifestCheck.ok) {
      problems.push({ field: "manifest", message: manifestCheck.message });
    } else if (!manifestCheck && lockfileCheck?.ok && lockfileCheck.lockfileVersion === 1) {
      problems.push({ field: "manifest", message: LOCKFILE_V1_NEEDS_MANIFEST });
    }
    if (problems.length > 0 || !lockfile || !lockfileCheck?.ok) return sendInvalid(res, problems);

    // Tracker 7.1: the packages are read now and saved with the scan. The file itself is never
    // stored. The scan stays PENDING ("Queued") until the OSV lookup reads these rows (week 9).
    let parsed: ParsedLockfile;
    try {
      parsed = readLockfile(lockfileCheck.json, manifestCheck?.ok ? manifestCheck.json : undefined);
    } catch (error) {
      // The shape was checked above; what's left is a v1 tree too deeply nested to read.
      if (!(error instanceof LockfileParseError)) throw error;
      return sendInvalid(res, [{ field: "lockfile", message: error.message }]);
    }
    const { dependencies, skipped } = parsed;
    // Tracker 8.2: a package.json that no longer matches the lockfile doesn't stop the scan,
    // but the user is told the result may be out of date.
    const warnings = manifestCheck?.ok ? compareWithManifest(lockfileCheck.json, manifestCheck.json) : [];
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
