// The queue and the ways to put work into it.
import { getSimDate } from "@stockpilot/core";
import { addDays, env, type Db } from "@stockpilot/db";
import { Queue, type ConnectionOptions, type JobsOptions } from "bullmq";

export const QUEUE_NAME = "stockpilot";

/** schedule-nightly is the 23:30 alarm. It only enqueues a nightly job with a fixed date. */
export type JobName = "schedule-nightly" | "nightly" | "manual-advance" | "manual-agent";
export interface JobData {
  targetDate?: string;
}
export type JobQueue = Queue<JobData, string, JobName>;

export function redisConnection(): ConnectionOptions {
  return {
    url: env("REDIS_URL", "redis://127.0.0.1:6379"),
    maxRetriesPerRequest: null, // required by BullMQ: keep waiting while Redis restarts
  };
}

export const createQueue = (name = QUEUE_NAME): JobQueue =>
  new Queue(name, { connection: redisConnection() });

// BullMQ ignores a new job while one with the same id is still stored. That is handy against
// double clicks, but a stored failure would block every retry, so finished jobs are removed.
// What really prevents a repeated night is the database (see runNightly).
const jobOptions = (jobId: string): JobsOptions => ({
  jobId,
  removeOnComplete: true,
  removeOnFail: true,
});

const nextDate = async (db: Db) => addDays(await getSimDate(db), 1);

export async function enqueueNightly(queue: JobQueue, targetDate: string): Promise<string> {
  const id = `nightly-${targetDate}`;
  await queue.add("nightly", { targetDate }, jobOptions(id));
  return id;
}

export async function enqueueNextNightly(queue: JobQueue, db: Db): Promise<string> {
  return enqueueNightly(queue, await nextDate(db));
}

export async function enqueueManualAdvance(queue: JobQueue, db: Db): Promise<string> {
  const targetDate = await nextDate(db);
  const id = `manual-advance-${targetDate}`;
  await queue.add("manual-advance", { targetDate }, jobOptions(id));
  return id;
}

export async function enqueueManualAgent(queue: JobQueue, db: Db): Promise<string> {
  const id = `manual-agent-${await getSimDate(db)}-${Date.now()}`;
  await queue.add("manual-agent", {}, jobOptions(id));
  return id;
}
