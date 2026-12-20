import { settings } from "@stockpilot/db";
import { createTestDb, postgresAvailable } from "@stockpilot/db/testing";
import { afterAll, beforeEach, beforeAll, describe, expect, it } from "vitest";
import { advanceSimDate, getSimDate } from "../src/sim-clock.js";

describe.skipIf(!(await postgresAvailable()))("simulated clock", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    testDb = await createTestDb("sim_clock");
  });
  afterAll(() => testDb?.drop());
  beforeEach(async () => {
    await testDb.db.delete(settings);
    await testDb.db
      .insert(settings)
      .values({ weeklyBudget: 1000, simDate: "2017-09-30", maxDraftsPerRun: 5 });
  });

  it("moves forward one day", async () => {
    expect(await advanceSimDate(testDb.db, "2017-10-01")).toBe(true);
    expect(await getSimDate(testDb.db)).toBe("2017-10-01");
  });

  it("refuses to repeat a day, go back or skip ahead", async () => {
    for (const target of ["2017-09-30", "2017-09-29", "2017-10-02"]) {
      expect(await advanceSimDate(testDb.db, target)).toBe(false);
    }
    expect(await getSimDate(testDb.db)).toBe("2017-09-30");
  });

  it("lets only one of two simultaneous callers advance", async () => {
    const results = await Promise.all([
      advanceSimDate(testDb.db, "2017-10-01"),
      advanceSimDate(testDb.db, "2017-10-01"),
    ]);
    expect(results.sort()).toEqual([false, true]);
  });

  it("explains an unseeded database", async () => {
    await testDb.db.delete(settings);
    await expect(getSimDate(testDb.db)).rejects.toThrow("not seeded");
  });
});
