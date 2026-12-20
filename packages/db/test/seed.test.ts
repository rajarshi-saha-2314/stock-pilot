import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { count, eq, gte, lt, max, min } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readKaggleSales } from "../src/import-sales.js";
import { agentRuns, items, salesDaily, salesSource, settings, stockLevels } from "../src/schema.js";
import { loadCatalog, seed } from "../src/seed.js";
import { createTestDb, postgresAvailable } from "../src/testing.js";

const START = "2017-10-01";

describe("catalog", () => {
  const catalog = loadCatalog();

  it("maps every Kaggle item id exactly once", () => {
    const ids = catalog.items.map((item) => item.kaggleItemId).sort((a, b) => a - b);
    expect(ids).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it("only references suppliers that exist", () => {
    const supplierIds = new Set(catalog.suppliers.map((supplier) => supplier.id));
    expect(catalog.items.filter((item) => !supplierIds.has(item.supplierId))).toEqual([]);
  });
});

describe("readKaggleSales", () => {
  const dir = mkdtempSync(join(tmpdir(), "stockpilot-"));
  const file = join(dir, "sales.csv");
  afterAll(() => rmSync(dir, { recursive: true }));

  it("keeps store 1 only", async () => {
    writeFileSync(file, "date,store,item,sales\n2017-01-01,1,7,40\n2017-01-01,2,7,99\n");
    expect(await readKaggleSales(file)).toEqual([
      { date: "2017-01-01", kaggleItemId: 7, sales: 40 },
    ]);
  });

  it("rejects a file with the wrong columns", async () => {
    writeFileSync(file, "date,item,sales\n2017-01-01,7,40\n");
    await expect(readKaggleSales(file)).rejects.toThrow("Unexpected CSV header");
  });
});

describe.skipIf(!(await postgresAvailable()))("seed", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    testDb = await createTestDb("seed");
    expect(await seed(testDb.db, { mode: "fixture", startDate: START })).toBe(true);
  });
  afterAll(() => testDb?.drop());

  it("splits sales into history and replay data at the start date", async () => {
    const [history] = await testDb.db.select({ last: max(salesDaily.date) }).from(salesDaily);
    const [replay] = await testDb.db.select({ first: min(salesSource.date) }).from(salesSource);
    expect(history?.last).toBe("2017-09-30");
    expect(replay?.first).toBe(START);
  });

  it("gives every item opening stock within its limit", async () => {
    const rows = await testDb.db
      .select({ onHand: stockLevels.onHand, maxStock: items.maxStock })
      .from(stockLevels)
      .innerJoin(items, eq(items.id, stockLevels.itemId));
    expect(rows).toHaveLength(50);
    expect(rows.every((row) => row.onHand > 0 && row.onHand <= row.maxStock)).toBe(true);
  });

  it("starts the clock on the day before the first replayed day", async () => {
    const [row] = await testDb.db.select().from(settings);
    expect(row?.simDate).toBe("2017-09-30");
  });

  it("does nothing when run again", async () => {
    const countRows = async () => [
      await testDb.db.select({ n: count() }).from(salesDaily).where(lt(salesDaily.date, START)),
      await testDb.db.select({ n: count() }).from(salesSource).where(gte(salesSource.date, START)),
    ];
    const before = await countRows();
    expect(await seed(testDb.db, { mode: "fixture", startDate: START })).toBe(false);
    expect(await countRows()).toEqual(before);
  });

  it("allows only one succeeded nightly run per simulated day", async () => {
    const run = { simDate: START, trigger: "nightly", status: "succeeded" } as const;
    await testDb.db.insert(agentRuns).values(run);
    // Failed and manual runs on the same day are fine
    await testDb.db.insert(agentRuns).values([
      { ...run, status: "failed" },
      { ...run, trigger: "manual" },
    ]);
    await expect(testDb.db.insert(agentRuns).values(run)).rejects.toMatchObject({
      cause: { constraint: "one_succeeded_nightly_run_per_day" },
    });
  });
});
