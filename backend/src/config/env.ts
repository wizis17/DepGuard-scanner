import "dotenv/config";
import { EnvSchema } from "./env-schema.js";

// Validate environment variables once at startup (the rules are in env-schema.ts).
const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  console.error("Copy backend/.env.example to backend/.env and fill in the values.");
  process.exit(1);
}

export const env = parsed.data;
