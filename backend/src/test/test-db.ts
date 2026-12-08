import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

/**
 * The URL of the database used by `*.db.test.ts` files, or null when TEST_DATABASE_URL is
 * not set (those tests are then skipped locally). In CI it must be set, so the tests can't be
 * skipped there by accident. The database name must end in `_test` or `_ci`, so a mistake in
 * .env can never point the tests (which create and delete rows) at the development database.
 */
export function testDatabaseUrl(): string | null {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    if (process.env.CI) throw new Error("TEST_DATABASE_URL must be set in CI so the database tests run");
    return null;
  }
  const name = new URL(url).pathname.slice(1);
  if (!/_(test|ci)$/.test(name)) {
    throw new Error(`Refusing to run database tests against "${name}": the name must end in _test or _ci`);
  }
  return url;
}

export function connectTestDb(url: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}
