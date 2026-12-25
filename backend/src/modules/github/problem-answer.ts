import type { GitHubProblem } from "./github-api.js";

/** The exact texts a person sees for GitHub's answers (tracker 13.4, D49). */
export const GITHUB_TEXT = {
  badLink: "Paste a GitHub repository link, like https://github.com/owner/repo.",
  badBranch: "That isn't a valid branch name.",
  repoNotFound: "We couldn't find that repository. It may be private: DepGuard reads public repositories only.",
  branchNotFound: "That branch doesn't exist in this repository.",
  noLockfile: "No package-lock.json in this branch. DepGuard scans npm projects that commit their lockfile.",
  expired: "Your GitHub connection has expired. Connect again.",
  unavailable: "GitHub didn't answer. Try again.",
  tooManyImports: "Too many GitHub imports. Try again later.",
  tooLarge: "This file is over the 5 MB limit.",
  connectFirst: "Connect GitHub first",
} as const;

const invalid = (field: string, message: string) => ({ status: 400, body: { error: "Invalid input", details: [{ field, message }] } });

/** "HH:MM UTC". */
const utcTime = (date: Date) => `${date.toISOString().slice(11, 16)} UTC`;

/**
 * GitHub's problem as DepGuard's status and body. `offerConnect`: connecting GitHub would help and this
 * person can do it, so it is suggested when GitHub's limit is used up.
 */
export function answerFor(problem: GitHubProblem, { offerConnect }: { offerConnect: boolean }): { status: number; body: object } {
  switch (problem.kind) {
    case "repo-not-found":
      return invalid("repo", GITHUB_TEXT.repoNotFound);
    case "branch-not-found":
      return invalid("branch", GITHUB_TEXT.branchNotFound);
    case "too-large":
      return { status: 413, body: { error: "File too large", details: [{ field: "lockfile", message: GITHUB_TEXT.tooLarge }] } };
    case "rate-limited": {
      const when = problem.resetAt ? `GitHub's request limit is used up until ${utcTime(problem.resetAt)}.` : "GitHub's request limit is used up. Try again later.";
      return { status: 429, body: { error: offerConnect ? `${when} Connect GitHub to get your own limit.` : when } };
    }
    case "unauthorized":
      return { status: 409, body: { error: GITHUB_TEXT.expired } };
    case "unavailable":
      return { status: 502, body: { error: GITHUB_TEXT.unavailable } };
  }
}
