/** A user's "Connect GitHub" (tracker 13.4, D49): read-only access to their public repos. Never a way to sign in. */
export interface GitHubConnection {
  githubUserId: string;
  login: string;
  /** The plain token, only ever inside the server; the database holds it encrypted. */
  token: string;
}

export interface ConnectionStore {
  get(userId: string): Promise<GitHubConnection | null>;
  /** Insert or replace the user's one connection. */
  save(userId: string, connection: GitHubConnection): Promise<void>;
  remove(userId: string): Promise<boolean>;
}
