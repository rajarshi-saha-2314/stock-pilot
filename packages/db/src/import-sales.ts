import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { Db } from "./client.js";
import { addDays } from "./dates.js";
import { salesDaily, salesSource } from "./schema.js";

export interface SalesRow {
  date: string;
  kaggleItemId: number;
  sales: number;
}

const STORE_ID = 1;
// Kaggle sales are unitless and average 47 a day per item. A fifth of that suits one small shop.
export const SALES_SCALE = 0.2;
const BATCH_SIZE = 5000;

export const scaleSales = (sales: number) => Math.round(sales * SALES_SCALE);

/** Read store 1 from the Kaggle file, line by line (it has 913,000 rows). */
export async function readKaggleSales(csvPath: string): Promise<SalesRow[]> {
  const rows: SalesRow[] = [];
  let header: string | undefined;
  for await (const line of createInterface({ input: createReadStream(csvPath) })) {
    if (header === undefined) {
      header = line.trim();
      if (header !== "date,store,item,sales") throw new Error(`Unexpected CSV header: ${header}`);
      continue;
    }
    const [date, store, item, sales] = line.trim().split(",");
    if (Number(store) !== STORE_ID) continue;
    rows.push({ date: date!, kaggleItemId: Number(item), sales: Number(sales) });
  }
  return rows;
}

/**
 * Synthetic sales for tests and CI, which do not have the Kaggle file.
 * A weekend peak plus repeatable noise, in the same units and layout as the real data.
 */
export function makeFixtureSales(startDate: string): SalesRow[] {
  const rows: SalesRow[] = [];
  for (let day = -120; day < 60; day++) {
    const date = addDays(startDate, day);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weekendBoost = weekday === 0 || weekday === 6 ? 1.3 : 1;
    for (let item = 1; item <= 50; item++) {
      const base = 25 + ((item * 37) % 60);
      const noise = 0.9 + (((day + 120) * 31 + item * 17) % 21) / 100;
      rows.push({ date, kaggleItemId: item, sales: Math.round(base * weekendBoost * noise) });
    }
  }
  return rows;
}

/** Days before startDate become known history. Later days wait in sales_source for the replay. */
export async function importSales(
  db: Db,
  rows: SalesRow[],
  itemIdByKaggleId: Map<number, number>,
  startDate: string,
): Promise<void> {
  const history: (typeof salesDaily.$inferInsert)[] = [];
  const replay: (typeof salesSource.$inferInsert)[] = [];
  for (const row of rows) {
    const itemId = itemIdByKaggleId.get(row.kaggleItemId);
    if (itemId === undefined) throw new Error(`No catalog item for Kaggle id ${row.kaggleItemId}`);
    const qty = scaleSales(row.sales);
    if (row.date < startDate) {
      // Past stockouts are unknown, so assume all historical demand was met
      history.push({ date: row.date, itemId, qtyDemanded: qty, qtySold: qty, lostQty: 0 });
    } else {
      replay.push({ date: row.date, itemId, qtyDemanded: qty });
    }
  }
  // Postgres allows 65,535 parameters per statement, so insert in batches
  for (let i = 0; i < history.length; i += BATCH_SIZE) {
    await db.insert(salesDaily).values(history.slice(i, i + BATCH_SIZE));
  }
  for (let i = 0; i < replay.length; i += BATCH_SIZE) {
    await db.insert(salesSource).values(replay.slice(i, i + BATCH_SIZE));
  }
}
