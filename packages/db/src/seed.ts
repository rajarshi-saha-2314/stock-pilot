import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { avg, gte } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./client.js";
import { addDays } from "./dates.js";
import { repoRoot, simStartDate } from "./env.js";
import { importSales, makeFixtureSales, readKaggleSales } from "./import-sales.js";
import { items, salesDaily, settings, stockLevels, suppliers } from "./schema.js";

const supplierSchema = z.object({
  id: z.int().positive(),
  name: z.string().min(1),
  category: z.string().min(1),
  leadTimeDays: z.int().positive(),
  minOrderValue: z.number().nonnegative(),
});

const itemSchema = z.object({
  id: z.int().positive(),
  kaggleItemId: z.int().min(1).max(50),
  name: z.string().min(1),
  category: z.string().min(1),
  unit: z.string().min(1),
  packSize: z.int().positive(),
  unitCost: z.number().positive(),
  shelfLifeDays: z.int().positive().nullable(),
  maxStock: z.int().positive(),
  supplierId: z.int().positive(),
  active: z.boolean(),
});

export const DEFAULT_WEEKLY_BUDGET = 120_000;
const DEFAULT_MAX_DRAFTS_PER_RUN = 10;
const OPENING_STOCK_DAYS = 7;
const RECENT_DEMAND_DAYS = 28;

const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(resolve(repoRoot(), "data/catalog", file), "utf8"));

export function loadCatalog() {
  return {
    suppliers: z.array(supplierSchema).parse(readJson("suppliers.json")),
    items: z.array(itemSchema).length(50).parse(readJson("items.json")),
  };
}

export type SeedMode = "kaggle" | "fixture";

export interface SeedOptions {
  mode: SeedMode;
  startDate?: string;
  csvPath?: string;
}

async function loadSales(mode: SeedMode, startDate: string, csvPath: string) {
  if (mode === "fixture") return makeFixtureSales(startDate);
  if (!existsSync(csvPath)) {
    throw new Error(`${csvPath} not found. Add the Kaggle file or set SEED_MODE=fixture.`);
  }
  return readKaggleSales(csvPath);
}

/** Fill an empty database. Returns false, changing nothing, if it was already seeded. */
export async function seed(db: Db, options: SeedOptions): Promise<boolean> {
  const startDate = options.startDate ?? simStartDate();
  const csvPath = options.csvPath ?? resolve(repoRoot(), "data/raw/train.csv");
  if ((await db.select().from(settings)).length > 0) return false;

  const catalog = loadCatalog();
  const sales = await loadSales(options.mode, startDate, csvPath);

  // One transaction: a crash halfway must not leave a database that looks seeded
  await db.transaction(async (tx) => {
    await tx.insert(suppliers).values(catalog.suppliers);
    await tx.insert(items).values(catalog.items);

    const itemIds = new Map(catalog.items.map((item) => [item.kaggleItemId, item.id]));
    await importSales(tx, sales, itemIds, startDate);

    const recent = await tx
      .select({ itemId: salesDaily.itemId, perDay: avg(salesDaily.qtySold).mapWith(Number) })
      .from(salesDaily)
      .where(gte(salesDaily.date, addDays(startDate, -RECENT_DEMAND_DAYS)))
      .groupBy(salesDaily.itemId);
    const perDay = new Map(recent.map((row) => [row.itemId, row.perDay]));

    await tx.insert(stockLevels).values(
      catalog.items.map((item) => ({
        itemId: item.id,
        onHand: Math.min(
          item.maxStock,
          Math.round((perDay.get(item.id) ?? 0) * OPENING_STOCK_DAYS),
        ),
      })),
    );

    await tx.insert(settings).values({
      weeklyBudget: DEFAULT_WEEKLY_BUDGET,
      // The clock holds the last finished day, so the first cycle replays startDate itself
      simDate: addDays(startDate, -1),
      maxDraftsPerRun: DEFAULT_MAX_DRAFTS_PER_RUN,
    });
  });
  return true;
}
