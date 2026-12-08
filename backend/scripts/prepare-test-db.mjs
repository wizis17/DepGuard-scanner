// Creates the test database named in TEST_DATABASE_URL (if missing) and applies all
// migrations to it. Run from backend/:  npm run db:test:prepare
// Safe to run again: an existing database is kept, and only new migrations are applied.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error("TEST_DATABASE_URL is not set. Add it to backend/.env (see .env.example).");
  process.exit(1);
}

const name = new URL(url).pathname.slice(1);
// Same rule as src/test/test-db.ts; it also makes the name safe to put in CREATE DATABASE.
if (!/^[a-z0-9_]+_(test|ci)$/.test(name)) {
  console.error(`Refusing to prepare "${name}": the database name must end in _test or _ci.`);
  process.exit(1);
}

// Connect to the server's built-in "postgres" database to create the test database.
const adminUrl = new URL(url);
adminUrl.pathname = "/postgres";
adminUrl.search = "";
const client = new pg.Client({ connectionString: adminUrl.toString() });
await client.connect();
const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
if (rowCount === 0) {
  await client.query(`CREATE DATABASE "${name}"`);
  console.log(`Created database ${name}`);
} else {
  console.log(`Database ${name} already exists`);
}
await client.end();

// Apply migrations with DATABASE_URL pointed at the test database for this one command.
const prismaCli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));
const result = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
});
process.exit(result.status ?? 1);
