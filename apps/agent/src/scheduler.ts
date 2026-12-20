import type { JobQueue } from "./queue.js";

export const NIGHTLY_SCHEDULE = {
  pattern: "30 23 * * *",
  tz: "Asia/Kolkata", // BullMQ would use UTC otherwise, which is 5:00 in the morning in India
};

/** Create or update the nightly alarm. Safe to call on every start. */
export async function scheduleNightly(queue: JobQueue): Promise<void> {
  await queue.upsertJobScheduler("schedule-nightly", NIGHTLY_SCHEDULE, {
    name: "schedule-nightly",
    opts: { removeOnComplete: true, removeOnFail: true },
  });
}
