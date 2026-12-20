// The agent service: one worker, the nightly schedule and the HTTP trigger in a single process.
import { startTracing, stopTracing } from "@stockpilot/core/langfuse";
import { createDb, env, loadEnv, type Db } from "@stockpilot/db";
import { Worker, type Job } from "bullmq";
import { advanceDay, failInterruptedRuns, runNightly, type AgentRunner } from "./jobs.js";
import {
  createQueue,
  enqueueNextNightly,
  redisConnection,
  type JobData,
  type JobName,
  type JobQueue,
} from "./queue.js";
import { runAgent } from "./run-agent.js";
import { scheduleNightly } from "./scheduler.js";
import { createTriggerApp } from "./trigger.js";

function targetDateOf(job: Job<JobData, string, JobName>): string {
  if (!job.data.targetDate) throw new Error(`Job ${job.id} has no target date`);
  return job.data.targetDate;
}

export function createWorker(queue: JobQueue, db: Db, agent: AgentRunner = runAgent) {
  return new Worker<JobData, string, JobName>(
    queue.name,
    async (job) => {
      switch (job.name) {
        case "schedule-nightly":
          return `enqueued ${await enqueueNextNightly(queue, db)}`;
        case "nightly":
          return runNightly(db, targetDateOf(job), agent);
        case "manual-advance":
          return (await advanceDay(db, targetDateOf(job))) ? "advanced" : "skipped";
        case "manual-agent":
          return `agent ${(await agent(db, "manual")).status}`;
      }
    },
    // One job at a time: the clock, the stock and the budget must not change under a running agent
    { connection: redisConnection(), concurrency: 1 },
  );
}

async function main(): Promise<void> {
  loadEnv();
  startTracing();
  const { db, close } = createDb();
  const queue = createQueue();

  const interrupted = await failInterruptedRuns(db);
  if (interrupted > 0) console.warn(`Marked ${interrupted} interrupted run(s) as failed`);

  await scheduleNightly(queue);
  const worker = createWorker(queue, db);
  worker.on("completed", (job, result) => console.log(`${job.id}: ${result}`));
  worker.on("failed", (job, error) => console.error(`${job?.id} failed: ${error.message}`));
  worker.on("error", (error) => console.error(`Worker error: ${error.message}`));

  const port = Number(env("AGENT_PORT", "3002"));
  const server = createTriggerApp(queue, db).listen(port, () =>
    console.log(`StockPilot agent service listening on port ${port}`),
  );

  const stop = async () => {
    server.close();
    await worker.close(); // waits for the current job
    await queue.close();
    await close();
    await stopTracing();
    process.exit(0);
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());
}

if (import.meta.main) await main();
