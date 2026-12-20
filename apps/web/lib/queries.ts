// What the pages show.
import { createForecastClient, getCommittedInWeek, getInventory } from "@stockpilot/core";
import {
  addDays,
  agentRuns,
  items,
  poLines,
  purchaseOrders,
  salesDaily,
  settings,
  startOfWeek,
  suppliers,
} from "@stockpilot/db";
import { and, count, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { db } from "./db";

export const getForecast = createForecastClient();

export type OrderStatus = (typeof purchaseOrders.$inferSelect)["status"];

export async function getSettings() {
  const [row] = await db.select().from(settings);
  if (!row) throw new Error("The database is not seeded: run `npm run seed`");
  return row;
}

export async function getBudget() {
  const { simDate, weeklyBudget } = await getSettings();
  const used = await getCommittedInWeek(db, simDate);
  return { simDate, weekStart: startOfWeek(simDate), total: weeklyBudget, used };
}

/** Null when the forecast service is down: the rest of the dashboard must still work. */
export async function getInventoryOrNull() {
  try {
    return await getInventory(db, getForecast);
  } catch (error) {
    console.error("Inventory is not available:", error);
    return null;
  }
}

/** Demand that met an empty shelf in the last 7 days. The owner's view only, never the agent's. */
export async function getLostSales(simDate: string) {
  const [row] = await db
    .select({
      units: sql<number>`coalesce(sum(${salesDaily.lostQty}), 0)`.mapWith(Number),
      value: sql<number>`coalesce(sum(${salesDaily.lostQty} * ${items.unitCost}), 0)`.mapWith(
        Number,
      ),
    })
    .from(salesDaily)
    .innerJoin(items, eq(items.id, salesDaily.itemId))
    .where(and(gt(salesDaily.date, addDays(simDate, -7)), lte(salesDaily.date, simDate)));
  return row!;
}

export async function countDrafts(): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.status, "draft"));
  return row!.n;
}

export async function listOrders(statuses: OrderStatus[]) {
  const orders = await db
    .select({ order: purchaseOrders, supplier: suppliers })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(inArray(purchaseOrders.status, statuses))
    .orderBy(desc(purchaseOrders.id))
    .limit(100);
  if (orders.length === 0) return [];
  const lines = await db
    .select({ line: poLines, item: items })
    .from(poLines)
    .innerJoin(items, eq(items.id, poLines.itemId))
    .where(
      inArray(
        poLines.poId,
        orders.map(({ order }) => order.id),
      ),
    )
    .orderBy(poLines.id);
  return orders.map(({ order, supplier }) => ({
    ...order,
    supplier,
    lines: lines
      .filter(({ line }) => line.poId === order.id)
      .map(({ line, item }) => ({ ...line, item })),
  }));
}
export type OrderWithLines = Awaited<ReturnType<typeof listOrders>>[number];

export const listRuns = (limit: number) =>
  db.select().from(agentRuns).orderBy(desc(agentRuns.startedAt)).limit(limit);
export type Run = Awaited<ReturnType<typeof listRuns>>[number];
