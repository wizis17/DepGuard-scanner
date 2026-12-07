/** What the API may send to a client. Never includes the password hash. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
}

export interface StoredUser extends PublicUser {
  passwordHash: string;
}

export interface NewUser {
  name: string;
  email: string;
  passwordHash: string;
}

export class EmailTakenError extends Error {
  constructor() {
    super("Email already registered");
    this.name = "EmailTakenError";
  }
}

/**
 * Data access for users. The routes depend on this interface, not on Prisma, so route tests
 * can use an in-memory store. Emails are stored already normalised (trimmed, lower case).
 */
export interface UserStore {
  /** Throws EmailTakenError if the email is already registered. */
  create(user: NewUser): Promise<PublicUser>;
  findByEmail(email: string): Promise<StoredUser | null>;
  findById(id: string): Promise<PublicUser | null>;
}
