import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { getSimDate } from "@stockpilot/core";
import {
  agentRuns,
  purchaseOrders,
  salesDaily,
  salesSource,
  settings,
  stockLevels,
  type Db,
} from "@stockpilot/db";
import { seed } from "@stockpilot/db/seed";
import { createTestDb, postgresAvailable } from "@stockpilot/db/testing";
import { and, eq, gte } from "drizzle-orm";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { advanceDay, failInterruptedRuns, runNightly, type AgentRunner } from "../src/jobs.js";
import {
  createQueue,
  enqueueManualAdvance,
  enqueueManualAgent,
  enqueueNextNightly,
  enqueueNightly,
  type JobQueue,
} from "../src/queue.js";
import { runAgent } from "../src/run-agent.js";
import { scheduleNightly } from "../src/scheduler.js";
import { createTriggerApp } from "../src/trigger.js";
import { createWorker } from "../src/worker.js";
import { config, init, stream, success } from "./fake-sdk.js";

const YESTERDAY = "2017-09-30";
const DAY_1 = "2017-10-01";
const DAY_2 = "2017-10-02";
const MILK = 15;

async function redisAvailable(): Promise<boolean> {
  if (process.env.CI) return true; // in CI a missing Redis must fail loudly
  const redis = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
    lazyConnect: true,
    retryStrategy: () => null,
  });
  redis.on("error", () => {});
  return redis.connect().then(
    () => (redis.disconnect(), true),
    () => false,
  );
}

const hasRedis = await redisAvailable();

describe.skipIf(!(await postgresAvailable()))("jobs", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;

  beforeAll(async () => {
    testDb = await createTestDb("jobs");
    db = testDb.db;
    await seed(db, { mode: "fixture", startDate: DAY_1 });
  });
  afterAll(() => testDb?.drop());

  beforeEach(async () => {
    await db.delete(purchaseOrders);
    await db.delete(agentRuns);
    await db.delete(salesDaily).where(gte(salesDaily.date, DAY_1));
    await db.update(settings).set({ simDate: YESTERDAY });
    await db.update(stockLevels).set({ onHand: 100 });
  });

  // The real bookkeeping with a fake SDK, so the unique index is part of the test
  const agent = vi.fn<AgentRunner>((database, trigger) =>
    runAgent(database, trigger, config, () => stream(init(), success())),
  );
  afterEach(() => agent.mockClear());

  const stockOf = async (itemId: number) =>
    (await db.select().from(stockLevels).where(eq(stockLevels.itemId, itemId)))[0]!.onHand;
  const salesOn = (date: string) => db.select().from(salesDaily).where(eq(salesDaily.date, date));
  const succeededNightlies = () =>
    db
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.trigger, "nightly"), eq(agentRuns.status, "succeeded")));

  describe("advanceDay", () => {
    it("replays the day's demand, reduces stock and moves the clock", async () => {
      const demand = await db.select().from(salesSource).where(eq(salesSource.date, DAY_1));
      const milk = demand.find((row) => row.itemId === MILK)!.qtyDemanded;

      expect(await advanceDay(db, DAY_1)).toBe(true);
      expect(await getSimDate(db)).toBe(DAY_1);
      expect(await stockOf(MILK)).toBe(100 - milk);
      const sales = await salesOn(DAY_1);
      expect(sales).toHaveLength(50);
      expect(sales.find((row) => row.itemId === MILK)).toMatchObject({
        qtyDemanded: milk,
        qtySold: milk,
        lostQty: 0,
      });
    });

    it("sells only what is in stock and records the rest as lost", async () => {
      await db.update(stockLevels).set({ onHand: 2 }).where(eq(stockLevels.itemId, MILK));
      await advanceDay(db, DAY_1);
      const row = (await salesOn(DAY_1)).find((sale) => sale.itemId === MILK)!;
      expect(row.qtySold).toBe(2);
      expect(row.lostQty).toBe(row.qtyDemanded - 2);
      expect(row.lostQty).toBeGreaterThan(0);
      expect(await stockOf(MILK)).toBe(0);
    });

    it("refuses a day that is over, and a day that is not next", async () => {
      await advanceDay(db, DAY_1);
      const stock = await stockOf(MILK);
      expect(await advanceDay(db, DAY_1)).toBe(false);
      expect(await advanceDay(db, YESTERDAY)).toBe(false);
      expect(await advanceDay(db, "2017-10-05")).toBe(false);
      expect(await stockOf(MILK)).toBe(stock);
    });

    it("advances once when two callers race", async () => {
      const results = await Promise.all([advanceDay(db, DAY_1), advanceDay(db, DAY_1)]);
      expect(results.sort()).toEqual([false, true]);
      expect(await salesOn(DAY_1)).toHaveLength(50);
    });

    it("stops at the end of the dataset without moving the clock", async () => {
      await db.update(settings).set({ simDate: "2018-06-01" });
      await expect(advanceDay(db, "2018-06-02")).rejects.toThrow("dataset has ended");
      expect(await getSimDate(db)).toBe("2018-06-01");
    });
  });

  describe("runNightly", () => {
    it("advances first and runs the agent second", async () => {
      let dateSeenByAgent = "";
      const watchingAgent: AgentRunner = async (database) => {
        dateSeenByAgent = await getSimDate(database);
        expect(await salesOn(DAY_1)).toHaveLength(50);
        return { status: "succeeded" };
      };
      expect(await runNightly(db, DAY_1, watchingAgent)).toBe("agent ran");
      expect(dateSeenByAgent).toBe(DAY_1);
    });

    it("finishes a night that crashed between advancing and the agent", async () => {
      await advanceDay(db, DAY_1);
      const stock = await stockOf(MILK);
      expect(await runNightly(db, DAY_1, agent)).toBe("agent ran");
      expect(await stockOf(MILK)).toBe(stock);
      expect(await runNightly(db, DAY_1, agent)).toBe("skipped");
      expect(agent).toHaveBeenCalledTimes(1);
    });

    it("ignores a night that is long over and refuses to skip days", async () => {
      await advanceDay(db, DAY_1);
      await advanceDay(db, DAY_2);
      expect(await runNightly(db, DAY_1, agent)).toBe("skipped");
      await expect(runNightly(db, "2017-10-09", agent)).rejects.toThrow("Cannot skip");
      expect(agent).not.toHaveBeenCalled();
    });
  });

  it("marks runs that were cut off by a restart as failed", async () => {
    await db.insert(agentRuns).values({ simDate: DAY_1, trigger: "nightly" });
    expect(await failInterruptedRuns(db)).toBe(1);
    const [run] = await db.select().from(agentRuns);
    expect(run).toMatchObject({ status: "failed", error: "The worker stopped during this run" });
  });

  describe.skipIf(!hasRedis)("queue", () => {
    let queue: JobQueue;
    let worker: ReturnType<typeof createWorker>;

    beforeAll(() => {
      queue = createQueue(`stockpilot-test-${process.pid}`);
      worker = createWorker(queue, db, agent);
    });
    afterAll(async () => {
      await worker.close();
      await queue.obliterate({ force: true });
      await queue.close();
    });

    /** Run `add` and wait until the worker has finished that many jobs. */
    const runJobs = (jobs: number, add: () => Promise<unknown>) =>
      new Promise<string[]>((resolve, reject) => {
        const results: string[] = [];
        const onCompleted = (_job: unknown, result: string) => {
          if (results.push(result) < jobs) return;
          stop();
          resolve(results);
        };
        const onFailed = (_job: unknown, error: Error) => (stop(), reject(error));
        const stop = () => worker.off("completed", onCompleted).off("failed", onFailed);
        worker.on("completed", onCompleted).on("failed", onFailed);
        add().catch(reject);
      });

    it("processes one job at a time", () => {
      expect(worker.opts.concurrency).toBe(1);
    });

    it("never repeats a night, even after its job left Redis", async () => {
      expect(await runJobs(1, () => enqueueNightly(queue, DAY_1))).toEqual(["agent ran"]);
      expect(await queue.getJob(`nightly-${DAY_1}`)).toBeUndefined();

      // The id is free again, so BullMQ accepts the job and only the database stops it
      expect(await runJobs(1, () => enqueueNightly(queue, DAY_1))).toEqual(["skipped"]);
      expect(await getSimDate(db)).toBe(DAY_1);
      expect(await salesOn(DAY_2)).toEqual([]);
      expect(await succeededNightlies()).toHaveLength(1);
    });

    it("merges the same night enqueued twice at once", async () => {
      await worker.pause();
      await Promise.all([enqueueNightly(queue, DAY_1), enqueueNightly(queue, DAY_1)]);
      expect(await queue.getJobCountByTypes("waiting")).toBe(1);
      await runJobs(1, async () => worker.resume());
      expect(await succeededNightlies()).toHaveLength(1);
    });

    it("turns the nightly alarm into a job for the next date", async () => {
      const results = await runJobs(2, () => queue.add("schedule-nightly", {}));
      expect(results).toEqual([`enqueued nightly-${DAY_1}`, "agent ran"]);
      await runJobs(1, () => enqueueNextNightly(queue, db));
      expect(await getSimDate(db)).toBe(DAY_2);
    });

    it("runs the manual jobs separately", async () => {
      expect(await runJobs(1, () => enqueueManualAdvance(queue, db))).toEqual(["advanced"]);
      expect(agent).not.toHaveBeenCalled();
      expect(await runJobs(1, () => enqueueManualAgent(queue, db))).toEqual(["agent succeeded"]);
      expect(await getSimDate(db)).toBe(DAY_1);
      expect(agent).toHaveBeenCalledWith(db, "manual");
    });

    it("schedules the alarm for 23:30 in India, only once", async () => {
      await scheduleNightly(queue);
      await scheduleNightly(queue);
      const schedulers = await queue.getJobSchedulers();
      expect(schedulers).toHaveLength(1);
      expect(schedulers[0]).toMatchObject({ pattern: "30 23 * * *", tz: "Asia/Kolkata" });
      // India is 5:30 ahead of UTC and has no daylight saving time
      expect(new Date(schedulers[0]!.next!).toISOString()).toMatch(/T18:00:00/);
      await queue.removeJobScheduler("schedule-nightly");
    });

    it("the HTTP trigger only enqueues and never works inline", async () => {
      await worker.pause();
      const server = await new Promise<Server>((resolve) => {
        const s: Server = createTriggerApp(queue, db).listen(0, "127.0.0.1", () => resolve(s));
      });
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const advance = await fetch(`${url}/jobs/advance-day`, { method: "POST" });
      expect(advance.status).toBe(202);
      expect(await advance.json()).toEqual({ jobId: `manual-advance-${DAY_1}` });
      expect((await fetch(`${url}/jobs/run-agent`, { method: "POST" })).status).toBe(202);
      const { pending } = (await (await fetch(`${url}/jobs`)).json()) as { pending: string[] };
      expect(pending.sort()).toEqual(["manual-advance", "manual-agent"]);
      expect(await getSimDate(db)).toBe(YESTERDAY);
      expect(agent).not.toHaveBeenCalled();

      await runJobs(2, async () => worker.resume());
      expect(await getSimDate(db)).toBe(DAY_1);
      await new Promise((resolve) => server.close(resolve));
    });
  });
});
