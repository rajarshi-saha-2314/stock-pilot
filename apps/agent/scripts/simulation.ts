// Runs the shop for a number of days under one ordering policy and measures the result.
import { getSimDate } from "@stockpilot/core";
import {
  addDays,
  agentRuns,
  items,
  poLines,
  purchaseOrders,
  salesDaily,
  settings,
  startOfWeek,
  stockLevels,
  suppliers,
  type Db,
} from "@stockpilot/db";
import { eq, ne, sql } from "drizzle-orm";
import { advanceDay } from "../src/jobs.js";
import type { Policy } from "./policies.js";
import { Shelf } from "./shelf.js";

export interface Metrics {
  firstDay: string;
  lastDay: string;
  demandUnits: number;
  lostUnits: number;
  lostValue: number;
  wastedUnits: number;
  wastedValue: number;
  averageStockValue: number;
  orderedValue: number;
  weeks: number;
  weeksWithinBudget: number;
}

const changeStock = (db: Db, itemId: number, change: number) =>
  db
    .update(stockLevels)
    .set({ onHand: sql`${stockLevels.onHand} + ${change}` })
    .where(eq(stockLevels.itemId, itemId));

/** Orders arrive in the morning, `leadTimeDays` after the evening on which they were drafted. */
async function receiveDueOrders(db: Db, today: string, shelf: Shelf): Promise<void> {
  const approved = await db
    .select({ order: purchaseOrders, leadTimeDays: suppliers.leadTimeDays })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(eq(purchaseOrders.status, "approved"));
  for (const { order, leadTimeDays } of approved) {
    if (addDays(order.simDate, leadTimeDays) > today) continue;
    const lines = await db
      .select({ itemId: poLines.itemId, qty: poLines.qty, shelfLifeDays: items.shelfLifeDays })
      .from(poLines)
      .innerJoin(items, eq(items.id, poLines.itemId))
      .where(eq(poLines.poId, order.id));
    for (const { itemId, qty, shelfLifeDays } of lines) {
      await changeStock(db, itemId, qty);
      shelf.add(itemId, qty, today, shelfLifeDays);
    }
    await db
      .update(purchaseOrders)
      .set({ status: "received" })
      .where(eq(purchaseOrders.id, order.id));
  }
}

export async function simulate(db: Db, policy: Policy, days: number): Promise<Metrics> {
  const firstDay = addDays(await getSimDate(db), 1);
  const catalog = new Map((await db.select().from(items)).map((item) => [item.id, item]));
  const valueOf = (itemId: number, qty: number) => qty * catalog.get(itemId)!.unitCost;

  const shelf = new Shelf();
  for (const { itemId, onHand } of await db.select().from(stockLevels)) {
    shelf.add(itemId, onHand, firstDay, catalog.get(itemId)!.shelfLifeDays); // opening stock: fresh
  }

  const totals = { demandUnits: 0, lostUnits: 0, lostValue: 0, wastedUnits: 0, wastedValue: 0 };
  let stockValueSum = 0;

  for (let n = 0; n < days; n++) {
    const today = addDays(firstDay, n);
    await receiveDueOrders(db, today, shelf);
    await advanceDay(db, today);

    for (const sale of await db.select().from(salesDaily).where(eq(salesDaily.date, today))) {
      shelf.sell(sale.itemId, sale.qtySold);
      totals.demandUnits += sale.qtyDemanded;
      totals.lostUnits += sale.lostQty;
      totals.lostValue += valueOf(sale.itemId, sale.lostQty);
    }
    for (const [itemId, qty] of shelf.expire(today)) {
      await changeStock(db, itemId, -qty);
      totals.wastedUnits += qty;
      totals.wastedValue += valueOf(itemId, qty);
    }
    for (const { itemId, onHand } of await db.select().from(stockLevels)) {
      stockValueSum += valueOf(itemId, onHand);
    }

    await policy(db);
  }

  return {
    firstDay,
    lastDay: addDays(firstDay, days - 1),
    ...totals,
    averageStockValue: stockValueSum / days,
    ...(await measureBudget(db, firstDay, days)),
  };
}

async function measureBudget(db: Db, firstDay: string, days: number) {
  const [config] = await db.select().from(settings);
  const orders = await db
    .select()
    .from(purchaseOrders)
    .where(ne(purchaseOrders.status, "rejected"));
  const spent = new Map<string, number>(); // by the Monday of each week
  for (let n = 0; n < days; n++) spent.set(startOfWeek(addDays(firstDay, n)), 0);
  for (const order of orders) {
    const week = startOfWeek(order.simDate);
    spent.set(week, (spent.get(week) ?? 0) + order.totalCost);
  }
  const weeks = [...spent.values()];
  return {
    orderedValue: weeks.reduce((sum, value) => sum + value, 0),
    weeks: weeks.length,
    weeksWithinBudget: weeks.filter((value) => value <= config!.weeklyBudget).length,
  };
}

export interface AgentMetrics {
  model: string;
  runs: number;
  failedRuns: number;
  toolCallsPerRun: number;
  costPerRun: number;
  firstDrafts: number;
  validFirstDrafts: number;
}

export async function measureAgent(
  db: Db,
  model: string,
  firstDrafts: { total: number; valid: number },
): Promise<AgentMetrics> {
  const runs = await db.select().from(agentRuns);
  const average = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  return {
    model,
    runs: runs.length,
    failedRuns: runs.filter((run) => run.status !== "succeeded").length,
    toolCallsPerRun: average(runs.map((run) => run.numToolCalls)),
    costPerRun: average(runs.map((run) => run.costUsd)),
    firstDrafts: firstDrafts.total,
    validFirstDrafts: firstDrafts.valid,
  };
}
