import { Router, type NextFunction, type RequestHandler, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { sendInvalid } from "../../http/invalid-input.js";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import { requireOwner } from "../ownership/require-owner.js";
import type { ProjectsOptions } from "../projects/projects.routes.js";
import { readScanFiles } from "../scan-files/read-scan-files.js";
import type { ScanLimit } from "../scans/scan-limit.js";
import type { GitHubOptions } from "./github-options.js";
import { GitHubApiError } from "./github-api.js";
import { answerFor, GITHUB_TEXT } from "./problem-answer.js";
import { isBranchName, isCommitSha, isLockfilePath, parseRepoLink, type RepoName } from "./repo-link.js";

const HOUR = 60 * 60 * 1000;
const CHOOSE_AGAIN = "Choose a repository and a lockfile again.";

const LockfilesBody = z.object({ repo: z.string().max(500), branch: z.string().max(300).optional() });
const ScanBody = z.object({ repo: z.string().max(500), branch: z.string().max(300), commit: z.string().max(100), path: z.string().max(1000) });

/** What a request asks GitHub for, once its fields have passed every check. */
type LockfilesInput = { repo: RepoName; branch: string | null };
type ScanInput = { repo: RepoName; branch: string; commit: string; path: string };

/** The repo and branch fields; a 400 is sent here when they aren't usable. */
function readRepo(res: Response, repo: string, branch: string | undefined): LockfilesInput | null {
  const name = parseRepoLink(repo);
  if (!name) {
    sendInvalid(res, [{ field: "repo", message: GITHUB_TEXT.badLink }]);
    return null;
  }
  const chosen = branch?.trim() || null;
  if (chosen !== null && !isBranchName(chosen)) {
    sendInvalid(res, [{ field: "branch", message: GITHUB_TEXT.badBranch }]);
    return null;
  }
  return { repo: name, branch: chosen };
}

const checkLockfilesBody: RequestHandler = (req, res, next) => {
  const body = LockfilesBody.safeParse(req.body ?? {});
  if (!body.success) return sendInvalid(res, [{ field: "repo", message: GITHUB_TEXT.badLink }]);
  const input = readRepo(res, body.data.repo, body.data.branch);
  if (!input) return;
  res.locals.githubInput = input satisfies LockfilesInput;
  next();
};

const checkScanBody: RequestHandler = (req, res, next) => {
  const body = ScanBody.safeParse(req.body ?? {});
  if (!body.success) return sendInvalid(res, [{ field: String(body.error.issues[0]?.path[0] ?? "body"), message: CHOOSE_AGAIN }]);
  const read = readRepo(res, body.data.repo, body.data.branch);
  if (!read) return;
  const { commit, path } = body.data;
  if (read.branch === null) return sendInvalid(res, [{ field: "branch", message: GITHUB_TEXT.badBranch }]);
  if (!isCommitSha(commit)) return sendInvalid(res, [{ field: "commit", message: CHOOSE_AGAIN }]);
  if (!isLockfilePath(path)) return sendInvalid(res, [{ field: "path", message: CHOOSE_AGAIN }]);
  res.locals.githubInput = { repo: read.repo, branch: read.branch, commit, path } satisfies ScanInput;
  next();
};

/**
 * "Scan a GitHub repository" (tracker 13.4, D49): find a public repo's lockfiles, then scan one.
 * `projects` is mounted at /api/projects, `github` at /api/github: finding a repo's lockfiles
 * without a project is the Projects page's "Scan a repo" (tracker 13.5), so a project is made only
 * for a repo that can be scanned, by someone who has scans left this hour. Both share one hourly count.
 * In order: session, ownership (someone else's project never costs a GitHub call), the body's checks,
 * the hourly scans (D56), the person's token, then the hourly imports, so only requests that reach
 * GitHub count as imports. Without a connection the limit is lower: those requests share GitHub's 60 an
 * hour for the whole server, and one person must not be able to spend them all.
 */
export function createGitHubImportRouter(
  { github, projects, scanLimit }: { github: GitHubOptions; projects: ProjectsOptions; scanLimit: ScanLimit },
  tokens: SessionTokens,
) {
  const router = Router();
  const { api, connections, connect, importLimit = 30, anonymousImportLimit = 10 } = github;
  const canConnect = Boolean(connections && connect);
  const owned = requireOwner(projects.ownership, "project", "projectId");

  /** The person's own token when they have connected GitHub, else null (GitHub's shared limit). */
  const withToken: RequestHandler = async (_req, res, next) => {
    res.locals.githubToken = (await connections?.get(res.locals.userId!))?.token ?? null;
    next();
  };
  const limiter = rateLimit({
    windowMs: HOUR,
    limit: (_req, res) => (res.locals.githubToken ? importLimit : anonymousImportLimit),
    keyGenerator: (_req, res) => res.locals.userId as string,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: GITHUB_TEXT.tooManyImports },
  });
  const before = (...checks: RequestHandler[]) => [requireAuth(tokens), owned, ...checks, withToken, limiter];
  const projectless = Router();

  /** GitHub's problem as an answer; a token GitHub refuses is forgotten. Other errors go on to Express. */
  async function answerError(error: unknown, res: Response, next: NextFunction, token: string | null) {
    if (!(error instanceof GitHubApiError)) return next(error);
    if (error.problem.kind === "unauthorized" && token !== null) await connections?.remove(res.locals.userId!);
    const { status, body } = answerFor(error.problem, { offerConnect: canConnect && token === null });
    res.status(status).json(body);
  }

  const findLockfiles: RequestHandler = async (_req, res, next) => {
    const { repo, branch } = res.locals.githubInput as LockfilesInput;
    const token = res.locals.githubToken as string | null;
    try {
      const list = await api.findLockfiles(repo, branch, token);
      if (list.lockfiles.length === 0) return sendInvalid(res, [{ field: "repo", message: GITHUB_TEXT.noLockfile }]);
      res.json(list);
    } catch (error) {
      await answerError(error, res, next, token);
    }
  };

  router.post("/:projectId/github/lockfiles", ...before(checkLockfilesBody), findLockfiles);
  projectless.post("/lockfiles", requireAuth(tokens), checkLockfilesBody, scanLimit.check, withToken, limiter, findLockfiles);

  router.post("/:projectId/github/scans", ...before(checkScanBody, scanLimit.count), async (req, res, next) => {
    const { repo, branch, commit, path } = res.locals.githubInput as ScanInput;
    const token = res.locals.githubToken as string | null;
    try {
      const lockfile = await api.readFile(repo, commit, path, token);
      if (!lockfile) return sendInvalid(res, [{ field: "repo", message: GITHUB_TEXT.noLockfile }]);
      const manifestPath = path === "package-lock.json" ? "package.json" : `${path.slice(0, -"package-lock.json".length)}package.json`;
      const manifest = await api.readFile(repo, commit, manifestPath, token);

      // The same checks as an upload (tracker 6.2–8.2). The files are never stored.
      const files = readScanFiles(
        { originalname: path, buffer: lockfile },
        manifest ? { originalname: manifestPath, buffer: manifest } : undefined,
        "repository",
      );
      if (!files.ok) return sendInvalid(res, files.problems);
      const { dependencies, skipped } = files.parsed;
      const scan = await projects.store.addScan(req.params.projectId as string, res.locals.userId!, {
        sourceFileName: path,
        dependencies,
        skipped,
        warnings: files.warnings,
        source: { repo: `${repo.owner}/${repo.name}`, ref: branch, commit },
      });
      if (!scan) return void res.status(404).json({ error: "Not found" }); // deleted since the check
      res.status(202).json({
        scan,
        inventory: { packages: dependencies.length, direct: dependencies.filter((d) => d.isDirect).length, skipped },
        warnings: files.warnings,
      });
      projects.startScan(scan.id);
    } catch (error) {
      await answerError(error, res, next, token);
    }
  });

  return { projects: router, github: projectless };
}
