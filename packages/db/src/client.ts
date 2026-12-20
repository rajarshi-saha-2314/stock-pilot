import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { databaseUrl } from "./env.js";
import * as schema from "./schema.js";

/** Accepts both a connection and an open transaction, so helpers can be used inside either. */
export type Db = NodePgDatabase<typeof schema>;

export function createDb(url = databaseUrl()) {
  const pool = new pg.Pool({ connectionString: url });
  // Without a listener, losing an idle connection (a database restart) would crash the process.
  // The pool opens a new one by itself.
  pool.on("error", (error) => console.warn(`Database connection lost: ${error.message}`));
  return { db: drizzle(pool, { schema }) as Db, close: () => pool.end() };
}
