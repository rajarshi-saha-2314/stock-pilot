import { resolve } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./client.js";
import { repoRoot } from "./env.js";

export const runMigrations = (db: Db) =>
  migrate(db, { migrationsFolder: resolve(repoRoot(), "packages/db/drizzle") });
