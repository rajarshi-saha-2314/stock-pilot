// Throwaway databases for the tests and the evaluation, never the development one.
import pg from "pg";
import { createDb } from "./client.js";
import { databaseUrl, loadEnv } from "./env.js";
import { runMigrations } from "./migrate.js";

loadEnv();

const withDatabase = (url: string, name: string) => {
  const changed = new URL(url);
  changed.pathname = `/${name}`;
  return changed.toString();
};

/** A database cannot be dropped from within itself, so this connects to `postgres`. */
async function runAsAdmin(url: string, ...statements: string[]): Promise<void> {
  const client = new pg.Client({
    connectionString: withDatabase(url, "postgres"),
    connectionTimeoutMillis: 3000,
  });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

/** Lets tests skip without Postgres on a laptop. In CI a missing database must fail loudly. */
export async function postgresAvailable(): Promise<boolean> {
  if (process.env.CI) return true;
  return runAsAdmin(databaseUrl(), "select 1").then(
    () => true,
    () => false,
  );
}

/** Drop the database in this URL if it exists, then create it again with empty tables. */
export async function recreateDatabase(url: string) {
  const name = new URL(url).pathname.slice(1);
  if (!/^\w+$/.test(name)) throw new Error(`Unexpected database name: ${name}`);
  await runAsAdmin(url, `drop database if exists ${name} with (force)`, `create database ${name}`);
  const { db, close } = createDb(url);
  await runMigrations(db);
  return { db, close };
}

export async function createTestDb(name: string) {
  const dbName = `stockpilot_test_${name}`;
  const url = withDatabase(databaseUrl(), dbName);
  const { db, close } = await recreateDatabase(url);
  return {
    db,
    url,
    drop: async () => {
      await close();
      await runAsAdmin(url, `drop database if exists ${dbName} with (force)`);
    },
  };
}
