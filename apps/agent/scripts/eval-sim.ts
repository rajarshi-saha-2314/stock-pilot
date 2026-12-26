// Compares the agent with a simple reorder-point rule over the same simulated days.
//
//   npm run eval:sim                        14 days, both policies (needs ANTHROPIC_API_KEY)
//   npm run eval:sim -- --days 7
//   npm run eval:sim -- --baseline-only     no key and no cost; prints without saving
//
// Needs the isolated stack from docker-compose.eval.yml (npm run eval:up).
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createForecastClient } from "@stockpilot/core";
import { startTracing, stopTracing } from "@stockpilot/core/langfuse";
import { env, loadEnv, repoRoot, type Db } from "@stockpilot/db";
import { seed } from "@stockpilot/db/seed";
import { recreateDatabase } from "@stockpilot/db/testing";
import { loadAgentConfig } from "../src/config.js";
import { createAgentPolicy, reorderPointPolicy } from "./policies.js";
import { baselineTable, formatReport, updateSection } from "./sim-report.js";
import { measureAgent, simulate } from "./simulation.js";

loadEnv();
const { values: args } = parseArgs({
  options: {
    days: { type: "string", default: "14" },
    "baseline-only": { type: "boolean", default: false },
  },
});
const days = Number(args.days);
if (!Number.isInteger(days) || days < 1) throw new Error("--days must be a positive whole number");

const databaseUrl = env(
  "EVAL_DATABASE_URL",
  `postgres://stockpilot:stockpilot@127.0.0.1:${env("EVAL_POSTGRES_PORT", "5433")}/stockpilot_eval`,
);
// The name is the safety catch: this script drops the database it is pointed at
if (!new URL(databaseUrl).pathname.includes("eval")) {
  throw new Error("EVAL_DATABASE_URL must name a database with 'eval' in it: it will be dropped");
}

const getForecast = createForecastClient(
  env("EVAL_FORECAST_URL", `http://127.0.0.1:${env("EVAL_FORECAST_PORT", "8001")}`),
);
const config = {
  ...loadAgentConfig(),
  mcpUrl: env("EVAL_MCP_URL", `http://127.0.0.1:${env("EVAL_MCP_PORT", "3011")}/mcp`),
  mcpToken: env("MCP_TOKEN", "local-only-token"), // same fallback as docker-compose.eval.yml
};
if (!args["baseline-only"] && !config.apiKey) throw new Error("ANTHROPIC_API_KEY is not set");

/** The database is dropped and seeded again before each policy, so both start out identical. */
async function withFreshShop<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const { db, close } = await recreateDatabase(databaseUrl);
  try {
    await seed(db, { mode: env("SEED_MODE", "kaggle") === "fixture" ? "fixture" : "kaggle" });
    return await work(db);
  } finally {
    await close();
  }
}

console.log(`Reorder point: simulating ${days} days`);
const baseline = await withFreshShop((db) => simulate(db, reorderPointPolicy, days));

if (args["baseline-only"]) {
  console.log(baselineTable(baseline));
} else {
  startTracing();
  console.log(`Agent (${config.model}): simulating ${days} days`);
  const { policy, firstDrafts } = createAgentPolicy(config, getForecast, (run) =>
    console.log(
      `  ${run.simDate}: ${run.status}, ${run.numToolCalls} tool calls, $${run.costUsd.toFixed(4)}`,
    ),
  );
  const agent = await withFreshShop(async (db) => ({
    metrics: await simulate(db, policy, days),
    runs: await measureAgent(db, config.model, firstDrafts),
  }));
  await stopTracing();

  const report = formatReport(baseline, agent.metrics, agent.runs);
  const path = resolve(repoRoot(), "docs/EVAL_RESULTS.md");
  writeFileSync(path, updateSection(readFileSync(path, "utf8"), report));
  console.log(`\n${report}\n\nSaved to docs/EVAL_RESULTS.md`);
}
