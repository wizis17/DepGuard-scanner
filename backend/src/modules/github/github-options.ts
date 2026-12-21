import type { GitHubConnect } from "../auth/github-client.js";
import type { ConnectionStore } from "./connection-store.js";
import type { GitHubApi } from "./github-api.js";

/** "Scan a GitHub repository" (tracker 13.4, D49). */
export interface GitHubOptions {
  /** GitHub's REST API; always there, since pasting a public repo link needs no setup. */
  api: GitHubApi;
  /** Present only when connecting is set up (OAuth app and GITHUB_TOKEN_KEY). */
  connections?: ConnectionStore;
  connect?: GitHubConnect;
  /** GitHub requests (find or scan) per hour for a connected account, on its own GitHub quota. Default 30. */
  importLimit?: number;
  /**
   * The same without a connection. Those share GitHub's 60 requests an hour for the whole server, and a
   * find costs 3 of them, so the default 10 keeps one person under that budget. Default 10.
   */
  anonymousImportLimit?: number;
}
