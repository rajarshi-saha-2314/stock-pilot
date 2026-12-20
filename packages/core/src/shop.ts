// Database reads shared by the MCP server and the dashboard, so both see the same numbers and
// apply the rules to the same facts.
import {
  addDays,
  items,
  poLines,
  purchaseOrders,
  settings,
  startOfWeek,
  stockLevels,
  suppliers,
  type Db,
} from "@stockpilot/db";
import { and, between, eq, inArray, ne, sum } from "drizzle-orm";
import { demandOverDays } from "./constraints.js";
import type { GetForecast } from "./forecast-client.js";
import { getSimDate } from "./sim-clock.js";
import type { ConstraintContext, Draft } from "./types.js";

export const LOW_STOCK_DAYS = 3;

/** Value of every order in the Monday-Sunday week of `date`, except rejected ones. */
export async function getCommittedInWeek(
  db: Db,
  date: string,
  excludeOrderId?: number,
): Promise<number> {
  const monday = startOfWeek(date);
  const [row] = await db
    .select({ total: sum(purchaseOrders.totalCost).mapWith(Number) })
    .from(purchaseOrders)
    .where(
      and(
        between(purchaseOrders.simDate, monday, addDays(monday, 6)),
        ne(purchaseOrders.status, "rejected"),
        excludeOrderId === undefined ? undefined : ne(purchaseOrders.id, excludeOrderId),
      ),
    );
  return row?.total ?? 0;
}

/**
 * Units ordered but not yet received. Pending drafts count too: the owner may still approve them,
 * and ignoring them would make the agent order the same thing again every night.
 */
export async function getIncoming(db: Db, excludeOrderId?: number): Promise<Map<number, number>> {
  const rows = await db
    .select({ itemId: poLines.itemId, qty: sum(poLines.qty).mapWith(Number) })
    .from(poLines)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, poLines.poId))
    .where(
      and(
        inArray(purchaseOrders.status, ["draft", "approved"]),
        excludeOrderId === undefined ? undefined : ne(purchaseOrders.id, excludeOrderId),
      ),
    )
    .groupBy(poLines.itemId);
  return new Map(rows.map((row) => [row.itemId, row.qty]));
}

/** Daily forecasts by item id. Ids that do not exist are left out; checkDraft() reports them. */
export async function getDailyForecasts(
  db: Db,
  getForecast: GetForecast,
  itemIds: number[],
): Promise<Map<number, number[]>> {
  const known = await db.select({ id: items.id }).from(items).where(inArray(items.id, itemIds));
  if (known.length === 0) return new Map();
  const { forecasts } = await getForecast(
    known.map((item) => item.id),
    await getSimDate(db),
  );
  return new Map(forecasts.map((f) => [f.item_id, f.daily.map((day) => day.qty)]));
}

/** Collect everything checkDraft() needs to judge a draft. */
export async function loadConstraintContext(
  db: Db,
  draft: Draft,
  dailyForecasts: Map<number, number[]>,
  // For an order that is already saved: its own week counts, and not its own cost or quantities
  saved?: { orderId: number; simDate: string },
): Promise<ConstraintContext> {
  const [config] = await db.select().from(settings);
  if (!config) throw new Error("The database is not seeded: run `npm run seed`");
  const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, draft.supplierId));
  if (!supplier) throw new Error(`Supplier ${draft.supplierId} does not exist`);

  const incoming = await getIncoming(db, saved?.orderId);
  const rows = await db
    .select({ item: items, onHand: stockLevels.onHand })
    .from(items)
    .innerJoin(stockLevels, eq(stockLevels.itemId, items.id))
    .where(
      inArray(
        items.id,
        draft.lines.map((line) => line.itemId),
      ),
    );

  return {
    weeklyBudget: config.weeklyBudget,
    committedThisWeek: await getCommittedInWeek(
      db,
      saved?.simDate ?? config.simDate,
      saved?.orderId,
    ),
    supplierMinOrderValue: supplier.minOrderValue,
    items: rows.map(({ item, onHand }) => ({
      ...item,
      onHand,
      incoming: incoming.get(item.id) ?? 0,
      dailyForecast: dailyForecasts.get(item.id) ?? [],
    })),
  };
}

export interface InventoryRow {
  itemId: number;
  name: string;
  category: string;
  unit: string;
  supplierId: number;
  onHand: number;
  incoming: number;
  forecast7Days: number;
  /** Days until the shelf is empty at the forecast pace. Null when nothing is expected to sell. */
  daysOfCover: number | null;
  isLow: boolean;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** Stock and forecast for every active item, emptiest shelves first. */
export async function getInventory(db: Db, getForecast: GetForecast): Promise<InventoryRow[]> {
  const rows = await db
    .select({ item: items, onHand: stockLevels.onHand })
    .from(items)
    .innerJoin(stockLevels, eq(stockLevels.itemId, items.id))
    .where(eq(items.active, true));
  const incoming = await getIncoming(db);
  const forecasts = await getDailyForecasts(
    db,
    getForecast,
    rows.map(({ item }) => item.id),
  );

  return rows
    .map(({ item, onHand }) => {
      const daily = forecasts.get(item.id) ?? [];
      const weekly = demandOverDays(daily, 7);
      return {
        itemId: item.id,
        name: item.name,
        category: item.category,
        unit: item.unit,
        supplierId: item.supplierId,
        onHand,
        incoming: incoming.get(item.id) ?? 0,
        forecast7Days: round(weekly, 1),
        daysOfCover: weekly > 0 ? round((onHand * 7) / weekly, 1) : null,
        isLow: onHand < demandOverDays(daily, LOW_STOCK_DAYS),
      };
    })
    .sort((a, b) => (a.daysOfCover ?? Infinity) - (b.daysOfCover ?? Infinity));
}
