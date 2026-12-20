// Everything the owner can decide about an order. These functions are called by the server actions
// only. The agent and the MCP server have no way to reach them.
import {
  checkDraft,
  getDailyForecasts,
  loadConstraintContext,
  roundToPack,
  type CheckResult,
  type GetForecast,
} from "@stockpilot/core";
import { items, poLines, purchaseOrders, settings, stockLevels, type Db } from "@stockpilot/db";
import { eq, sql } from "drizzle-orm";

export interface ActionResult {
  ok: boolean;
  message: string;
}

const done = (message: string): ActionResult => ({ ok: true, message });
const refused = (message: string): ActionResult => ({ ok: false, message });

type Order = typeof purchaseOrders.$inferSelect;
type Line = typeof poLines.$inferSelect;

/**
 * Load an order inside a transaction and lock it. The settings row is locked first, exactly like
 * the agent's draft tool and the daily replay do, so budget and stock stand still during a check.
 */
async function lockOrder(tx: Db, orderId: number): Promise<{ order: Order; lines: Line[] } | null> {
  await tx.select().from(settings).for("update");
  const [order] = await tx
    .select()
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, orderId))
    .for("update");
  if (!order) return null;
  const lines = await tx
    .select()
    .from(poLines)
    .where(eq(poLines.poId, orderId))
    .orderBy(poLines.itemId);
  return { order, lines };
}

/** Run the same rules as the agent, without counting this order against itself. */
async function recheck(
  tx: Db,
  order: Order,
  lines: { itemId: number; qty: number }[],
  forecasts: Map<number, number[]>,
): Promise<CheckResult> {
  const draft = {
    supplierId: order.supplierId,
    lines: lines.map(({ itemId, qty }) => ({ itemId, qty })),
  };
  const saved = { orderId: order.id, simDate: order.simDate };
  return checkDraft(draft, await loadConstraintContext(tx, draft, forecasts, saved));
}

const errorsOf = (result: CheckResult) =>
  result.violations
    .filter((violation) => violation.severity === "error")
    .map((violation) => violation.message)
    .join(" · ");

/** Fetched before the transaction, so no lock is held while waiting for the forecast service. */
async function forecastsForOrder(db: Db, getForecast: GetForecast, orderId: number) {
  const lines = await db
    .select({ itemId: poLines.itemId })
    .from(poLines)
    .where(eq(poLines.poId, orderId));
  return getDailyForecasts(
    db,
    getForecast,
    lines.map((line) => line.itemId),
  );
}

export async function approveOrder(
  db: Db,
  getForecast: GetForecast,
  orderId: number,
): Promise<ActionResult> {
  const forecasts = await forecastsForOrder(db, getForecast, orderId);
  return db.transaction(async (tx) => {
    const found = await lockOrder(tx, orderId);
    if (found?.order.status !== "draft") return refused("This order is no longer a draft.");

    // The shop may have changed since the agent drafted this, so check again
    const result = await recheck(tx, found.order, found.lines, forecasts);
    if (!result.ok) return refused(`Not approved. ${errorsOf(result)}`);

    await tx
      .update(purchaseOrders)
      .set({ status: "approved", decidedAt: new Date() })
      .where(eq(purchaseOrders.id, orderId));
    return done("Approved.");
  });
}

export async function rejectOrder(db: Db, orderId: number, note: string): Promise<ActionResult> {
  return db.transaction(async (tx) => {
    const found = await lockOrder(tx, orderId);
    if (found?.order.status !== "draft") return refused("This order is no longer a draft.");
    await tx
      .update(purchaseOrders)
      .set({ status: "rejected", decidedAt: new Date(), decidedNote: note || null })
      .where(eq(purchaseOrders.id, orderId));
    return done("Rejected.");
  });
}

/** Change the quantity of one line. Rounded up to whole packs, then checked with the full order. */
export async function editLine(
  db: Db,
  getForecast: GetForecast,
  lineId: number,
  requestedQty: number,
): Promise<ActionResult> {
  const [target] = await db
    .select({ orderId: poLines.poId, packSize: items.packSize, unit: items.unit })
    .from(poLines)
    .innerJoin(items, eq(items.id, poLines.itemId))
    .where(eq(poLines.id, lineId));
  if (!target) return refused("This line no longer exists.");

  const qty = roundToPack(requestedQty, target.packSize);
  const forecasts = await forecastsForOrder(db, getForecast, target.orderId);

  return db.transaction(async (tx) => {
    const found = await lockOrder(tx, target.orderId);
    if (found?.order.status !== "draft") return refused("This order is no longer a draft.");

    const lines = found.lines.map((line) => (line.id === lineId ? { ...line, qty } : line));
    const result = await recheck(tx, found.order, lines, forecasts);
    if (!result.ok) return refused(`Not saved. ${errorsOf(result)}`);

    await tx.update(poLines).set({ qty, editedByOwner: true }).where(eq(poLines.id, lineId));
    await tx
      .update(purchaseOrders)
      .set({ totalCost: result.totalCost })
      .where(eq(purchaseOrders.id, found.order.id));
    return done(
      qty === requestedQty ? "Saved." : `Saved as ${qty}: whole packs of ${target.packSize}.`,
    );
  });
}

/** The goods arrived. This is the only place where stock goes up. */
export async function receiveOrder(db: Db, orderId: number): Promise<ActionResult> {
  return db.transaction(async (tx) => {
    const found = await lockOrder(tx, orderId);
    if (found?.order.status !== "approved") return refused("Only approved orders can be received.");

    for (const line of found.lines) {
      await tx
        .update(stockLevels)
        .set({ onHand: sql`${stockLevels.onHand} + ${line.qty}`, updatedAt: new Date() })
        .where(eq(stockLevels.itemId, line.itemId));
    }
    await tx
      .update(purchaseOrders)
      .set({ status: "received" })
      .where(eq(purchaseOrders.id, orderId));
    return done("Received. The stock is updated.");
  });
}

export async function setWeeklyBudget(db: Db, weeklyBudget: number): Promise<ActionResult> {
  await db.update(settings).set({ weeklyBudget });
  return done("Saved.");
}
