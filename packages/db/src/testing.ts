// Test helper: every test file gets its own throwaway database, never the development one.
import pg from "pg";
import { createDb } from "./client.js";
import { databaseUrl, loadEnv } from "./env.js";
import { runMigrations } from "./migrate.js";

loadEnv();

const withDatabase = (name: string) => {
  const url = new URL(databaseUrl());
  url.pathname = `/${name}`;
  return url.toString();
};

async function runAsAdmin(...statements: string[]): Promise<void> {
  const client = new pg.Client({
    connectionString: withDatabase("postgres"),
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
  return runAsAdmin("select 1").then(
    () => true,
    () => false,
  );
}

export async function createTestDb(name: string) {
  const dbName = `stockpilot_test_${name}`;
  await runAsAdmin(`drop database if exists ${dbName} with (force)`, `create database ${dbName}`);
  const url = withDatabase(dbName);
  const { db, close } = createDb(url);
  await runMigrations(db);
  return {
    db,
    url,
    drop: async () => {
      await close();
      await runAsAdmin(`drop database if exists ${dbName} with (force)`);
    },
  };
}
