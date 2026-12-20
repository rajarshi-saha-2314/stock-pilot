import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { databaseUrl } from "./env.js";
import * as schema from "./schema.js";

/** Accepts both a connection and an open transaction, so helpers can be used inside either. */
export type Db = NodePgDatabase<typeof schema>;

export function createDb(url = databaseUrl()) {
  const pool = new pg.Pool({ connectionString: url });
  return { db: drizzle(pool, { schema }) as Db, close: () => pool.end() };
}
