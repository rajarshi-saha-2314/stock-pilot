import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** Both src/ and dist/ sit three levels below the repo root. */
export const repoRoot = () => resolve(import.meta.dirname, "../../..");

/** Load the root .env if there is one. Variables that are already set win. */
export function loadEnv(): void {
  const path = resolve(repoRoot(), ".env");
  if (existsSync(path)) process.loadEnvFile(path);
}

/** Read a variable, treating an empty value as "not set" (as in .env.example). */
export function env(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export function databaseUrl(): string {
  const user = encodeURIComponent(env("POSTGRES_USER", "stockpilot"));
  const password = encodeURIComponent(env("POSTGRES_PASSWORD", "stockpilot"));
  const name = env("POSTGRES_DB", "stockpilot");
  return env("DATABASE_URL", `postgres://${user}:${password}@127.0.0.1:5432/${name}`);
}

/** LangFuse's address. Newer LangFuse docs call it LANGFUSE_BASE_URL, so both names work. */
export const langfuseHost = () =>
  env("LANGFUSE_HOST", env("LANGFUSE_BASE_URL", "https://cloud.langfuse.com"));

export const simStartDate = () => env("SIM_START_DATE", "2017-10-01");
