import type { GetForecast } from "@stockpilot/core";
import { poLines, purchaseOrders, settings, stockLevels, type Db } from "@stockpilot/db";
import { seed } from "@stockpilot/db/seed";
import { createTestDb, postgresAvailable } from "@stockpilot/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { formatRupees } from "../lib/format";
import { approveOrder, editLine, receiveOrder, rejectOrder, setWeeklyBudget } from "../lib/orders";

const RICE = 7; // supplier 5, pack of 10, ₹52, max 200, not perishable
const SUGAR = 2; // supplier 5, pack of 10, ₹42, max 200, not perishable

const getForecast: GetForecast = async (itemIds, asOfDate) => ({
  model_version: "fake",
  as_of_date: asOfDate,
  forecasts: itemIds.map((item_id) => ({
    item_id,
    daily: Array.from({ length: 7 }, () => ({ date: asOfDate, qty: 10 })),
    total: 70,
  })),
});

describe("formatRupees", () => {
  it("groups digits the Indian way", () => {
    expect(formatRupees(120000)).toBe("₹1,20,000");
    expect(formatRupees(12345678.5)).toBe("₹1,23,45,678.50");
  });
});

describe.skipIf(!(await postgresAvailable()))("owner actions", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  beforeAll(async () => {
    testDb = await createTestDb("web_orders");
    db = testDb.db;
    await seed(db, { mode: "fixture", startDate: "2017-10-01" });
  });
  afterAll(() => testDb?.drop());

  beforeEach(async () => {
    await db.delete(purchaseOrders);
    await db.update(settings).set({ weeklyBudget: 10_000 });
    await db.update(stockLevels).set({ onHand: 50 });
  });

  /** A saved draft with 20 rice (₹1,040) and 10 sugar (₹420). */
  async function createDraft() {
    const [order] = await db
      .insert(purchaseOrders)
      .values({ supplierId: 5, totalCost: 1460, simDate: "2017-09-30" })
      .returning();
    const lines = await db
      .insert(poLines)
      .values([
        { poId: order!.id, itemId: RICE, qty: 20, unitCost: 52, reason: "Test" },
        { poId: order!.id, itemId: SUGAR, qty: 10, unitCost: 42, reason: "Test" },
      ])
      .returning();
    return { orderId: order!.id, riceLine: lines[0]!.id };
  }
  const orderOf = async (id: number) =>
    (await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0]!;
  const lineOf = async (id: number) =>
    (await db.select().from(poLines).where(eq(poLines.id, id)))[0]!;
  const stockOf = async (id: number) =>
    (await db.select().from(stockLevels).where(eq(stockLevels.itemId, id)))[0]!.onHand;

  it("approves a draft that still fits the rules", async () => {
    const { orderId } = await createDraft();
    expect((await approveOrder(db, getForecast, orderId)).ok).toBe(true);
    expect(await orderOf(orderId)).toMatchObject({ status: "approved" });
    expect((await orderOf(orderId)).decidedAt).toBeInstanceOf(Date);
    expect(await stockOf(RICE)).toBe(50); // nothing arrives before it is received
  });

  it("does not count an order against its own budget", async () => {
    const { orderId } = await createDraft();
    await setWeeklyBudget(db, 1460);
    expect((await approveOrder(db, getForecast, orderId)).ok).toBe(true);
  });

  it("refuses to approve when the budget is used up", async () => {
    const { orderId } = await createDraft();
    await db
      .insert(purchaseOrders)
      .values({ supplierId: 1, status: "approved", totalCost: 9000, simDate: "2017-09-28" });
    const result = await approveOrder(db, getForecast, orderId);
    expect(result.ok).toBe(false);
    expect(result.message).toContain("costs ₹1,460 but only ₹1,000 of the weekly budget");
    expect((await orderOf(orderId)).status).toBe("draft");
  });

  it("refuses to approve when the shelf has filled up since", async () => {
    const { orderId } = await createDraft();
    await db.update(stockLevels).set({ onHand: 195 }).where(eq(stockLevels.itemId, RICE));
    expect((await approveOrder(db, getForecast, orderId)).message).toContain("maximum of 200");
  });

  it("rounds an edited quantity up to whole packs and updates the total", async () => {
    const { orderId, riceLine } = await createDraft();
    const result = await editLine(db, getForecast, riceLine, 33);
    expect(result).toEqual({ ok: true, message: "Saved as 40: whole packs of 10." });
    expect(await lineOf(riceLine)).toMatchObject({ qty: 40, editedByOwner: true });
    expect((await orderOf(orderId)).totalCost).toBe(40 * 52 + 10 * 42);
  });

  it("refuses an edit that breaks a rule and keeps the old quantity", async () => {
    const { orderId, riceLine } = await createDraft();
    expect((await editLine(db, getForecast, riceLine, 160)).message).toContain("maximum of 200");
    expect((await editLine(db, getForecast, riceLine, 0)).ok).toBe(false);
    expect(await lineOf(riceLine)).toMatchObject({ qty: 20, editedByOwner: false });
    expect((await orderOf(orderId)).totalCost).toBe(1460);
  });

  it("rejects with a note", async () => {
    const { orderId } = await createDraft();
    await rejectOrder(db, orderId, "Too much rice");
    expect(await orderOf(orderId)).toMatchObject({
      status: "rejected",
      decidedNote: "Too much rice",
    });
  });

  it("increases stock when an order is received, exactly once", async () => {
    const { orderId } = await createDraft();
    expect((await receiveOrder(db, orderId)).ok).toBe(false); // still a draft
    await approveOrder(db, getForecast, orderId);
    const results = await Promise.all([receiveOrder(db, orderId), receiveOrder(db, orderId)]);
    expect(results.map((result) => result.ok).sort()).toEqual([false, true]);
    expect(await stockOf(RICE)).toBe(70);
    expect(await stockOf(SUGAR)).toBe(60);
  });

  it("allows no decision on an order that was already decided", async () => {
    const { orderId, riceLine } = await createDraft();
    await approveOrder(db, getForecast, orderId);
    expect((await approveOrder(db, getForecast, orderId)).ok).toBe(false);
    expect((await rejectOrder(db, orderId, "")).ok).toBe(false);
    expect((await editLine(db, getForecast, riceLine, 10)).ok).toBe(false);
    expect((await approveOrder(db, getForecast, 999_999)).ok).toBe(false);
  });
});
