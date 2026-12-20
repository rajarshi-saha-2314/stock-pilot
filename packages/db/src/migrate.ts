import { resolve } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./client.js";
import { REPO_ROOT } from "./env.js";

export const runMigrations = (db: Db) =>
  migrate(db, { migrationsFolder: resolve(REPO_ROOT, "packages/db/drizzle") });
