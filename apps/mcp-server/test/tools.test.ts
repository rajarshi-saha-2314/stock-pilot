import type { GetForecast } from "@stockpilot/core";
import {
  addDays,
  agentRuns,
  items,
  poLines,
  purchaseOrders,
  salesDaily,
  seed,
  settings,
  stockLevels,
} from "@stockpilot/db";
import { createTestDb, postgresAvailable } from "@stockpilot/db/testing";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer } from "../src/server.js";
import { noTracing } from "../src/tracing.js";

const TODAY = "2017-09-30"; // a Saturday; its budget week runs from 25 September to 1 October
const DEMAND_PER_DAY = 10;
const SECRET_DEMAND = 987_654;

const RICE = 7; // supplier 5, pack of 10, ₹52, max 200, not perishable
const MILK = 15; // supplier 2, pack of 6, ₹26, max 48, lasts 2 days
const PANEER = 3; // supplier 2, pack of 5, ₹80, max 40, lasts 5 days

const getForecast = vi.fn<GetForecast>(async (itemIds, asOfDate) => ({
  model_version: "fake",
  as_of_date: asOfDate,
  forecasts: itemIds.map((item_id) => ({
    item_id,
    daily: Array.from({ length: 7 }, (_, day) => ({
      date: addDays(asOfDate, day + 1),
      qty: DEMAND_PER_DAY,
    })),
    total: DEMAND_PER_DAY * 7,
  })),
}));

describe.skipIf(!(await postgresAvailable()))("MCP tools", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;

  beforeAll(async () => {
    testDb = await createTestDb("mcp_tools");
    await seed(testDb.db, { mode: "fixture", startDate: addDays(TODAY, 1) });
    // A value that would stand out in any output if hidden demand ever leaked
    await testDb.db
      .update(salesDaily)
      .set({ qtyDemanded: SECRET_DEMAND, lostQty: SECRET_DEMAND })
      .where(eq(salesDaily.date, TODAY));
  });
  afterAll(() => testDb?.drop());

  beforeEach(async () => {
    const { db } = testDb;
    await db.delete(purchaseOrders);
    await db.delete(agentRuns);
    await db.update(settings).set({ weeklyBudget: 10_000, maxDraftsPerRun: 10 });
    await db.update(stockLevels).set({ onHand: 50 });
    await db.update(stockLevels).set({ onHand: 0 }).where(eq(stockLevels.itemId, MILK));
    await db.update(stockLevels).set({ onHand: 0 }).where(eq(stockLevels.itemId, PANEER));
  });

  async function connect(runId?: string) {
    const server = createServer({ db: testDb.db, getForecast, trace: noTracing, runId });
    const client = new Client({ name: "test", version: "1" });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    return client;
  }

  async function callRaw(name: string, args: Record<string, unknown> = {}, runId?: string) {
    const client = await connect(runId);
    const result = await client.callTool({ name, arguments: args });
    await client.close();
    return result as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content: { text: string }[];
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test output is checked by value
  async function call(name: string, args?: Record<string, unknown>, runId?: string): Promise<any> {
    const result = await callRaw(name, args, runId);
    expect(result.isError, result.content[0]?.text).toBeFalsy();
    return result.structuredContent;
  }

  const line = (item_id: number, qty: number) => ({ item_id, qty, reason: "Test reason" });
  const milkOrder = (qty: number) => ({ supplier_id: 2, lines: [line(MILK, qty)] });
  const rules = (result: { violations: { rule: string }[] }) =>
    result.violations.map((v) => v.rule);

  it("offers exactly the eight documented tools", async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "check_draft",
      "draft_purchase_order",
      "get_forecast",
      "get_item_details",
      "get_sales",
      "get_stock_levels",
      "get_store_summary",
      "list_orders",
    ]);
  });

  it("has no tool that could approve, reject, edit or receive an order", async () => {
    const { tools } = await (await connect()).listTools();
    const forbidden = /approve|reject|receive|edit|update|delete|cancel|place/i;
    expect(tools.filter((tool) => forbidden.test(tool.name))).toEqual([]);
    const writers = tools.filter((tool) => !tool.annotations?.readOnlyHint);
    expect(writers.map((tool) => tool.name)).toEqual(["draft_purchase_order"]);
  });

  it("never reveals real demand or lost sales", async () => {
    await call("draft_purchase_order", milkOrder(18));
    const outputs = [
      await call("get_store_summary"),
      await call("get_stock_levels"),
      await call("get_sales", { item_id: RICE, days: 60 }),
      await call("get_sales", { category: "dairy", days: 60 }),
      await call("get_forecast", { item_ids: [RICE] }),
      await call("get_item_details", { item_ids: [RICE] }),
      await call("check_draft", { supplier_id: 2, lines: [{ item_id: MILK, qty: 6 }] }),
      await call("list_orders"),
    ];
    const text = JSON.stringify(outputs);
    expect(text).not.toMatch(/qty_demanded|qtyDemanded|lost_qty|lostQty/);
    expect(text).not.toContain(String(SECRET_DEMAND));
  });

  it("get_store_summary reports the budget, low stock and pending drafts", async () => {
    await call("draft_purchase_order", milkOrder(18)); // ₹468
    expect(await call("get_store_summary")).toEqual({
      sim_date: TODAY,
      week_start: "2017-09-25",
      weekly_budget: 10_000,
      budget_used: 468,
      budget_left: 9_532,
      low_stock_items: 2,
      pending_drafts: 1,
    });
  });

  it("get_stock_levels lists everything, or only items below three days of demand", async () => {
    expect((await call("get_stock_levels")).items).toHaveLength(50);
    const low = (await call("get_stock_levels", { low_only: true })).items;
    expect(low.map((item: { item_id: number }) => item.item_id).sort()).toEqual([MILK, PANEER]);
    expect(low[0]).toMatchObject({ on_hand: 0, days_of_cover: 0, low: true });
  });

  it("get_sales returns the last N days for an item or a category", async () => {
    const item = await call("get_sales", { item_id: RICE, days: 7 });
    expect(item.daily).toHaveLength(7);
    expect(item.daily.at(-1).date).toBe(TODAY);
    const category = await call("get_sales", { category: "staples", days: 7 });
    expect(category.total).toBeGreaterThan(item.total);
  });

  it("get_sales rejects more than 60 days, and an unclear question", async () => {
    expect((await callRaw("get_sales", { item_id: RICE, days: 61 })).isError).toBe(true);
    expect((await callRaw("get_sales", { days: 7 })).isError).toBe(true);
    expect((await callRaw("get_sales", { item_id: 1, category: "dairy" })).isError).toBe(true);
  });

  it("get_forecast asks the forecast service as of the simulated date", async () => {
    getForecast.mockClear();
    const result = await call("get_forecast", { item_ids: [RICE, MILK] });
    expect(getForecast).toHaveBeenCalledWith([RICE, MILK], TODAY);
    expect(result.forecasts[0]).toMatchObject({ item_id: RICE, total: 70 });
    const tooMany = Array.from({ length: 51 }, (_, i) => i + 1);
    expect((await callRaw("get_forecast", { item_ids: tooMany })).isError).toBe(true);
  });

  it("get_item_details returns the ordering facts", async () => {
    const result = await call("get_item_details", { item_ids: [MILK] });
    expect(result.items).toEqual([
      {
        item_id: MILK,
        name: "Amul Taaza Milk 500ml",
        category: "dairy",
        unit: "pouch",
        pack_size: 6,
        unit_cost: 26,
        shelf_life_days: 2,
        max_stock: 48,
        active: true,
        supplier_id: 2,
        supplier_name: "Gokul Dairy Distributors",
        supplier_lead_time_days: 1,
        supplier_min_order_value: 500,
      },
    ]);
  });

  it("check_draft explains problems and saves nothing", async () => {
    const result = await call("check_draft", {
      supplier_id: 2,
      lines: [{ item_id: MILK, qty: 25 }],
    });
    expect(result.ok).toBe(false);
    expect(rules(result)).toEqual(["PACK_SIZE", "SHELF_LIFE"]);
    expect(result.adjusted_lines).toEqual([{ item_id: MILK, qty: 18 }]);
    expect(await testDb.db.select().from(purchaseOrders)).toEqual([]);
  });

  it("draft_purchase_order saves a valid draft linked to its run", async () => {
    const [run] = await testDb.db
      .insert(agentRuns)
      .values({ simDate: TODAY, trigger: "nightly" })
      .returning();
    const result = await call(
      "draft_purchase_order",
      { supplier_id: 2, lines: [line(MILK, 18), line(PANEER, 10)] },
      run!.id,
    );
    expect(result).toMatchObject({ saved: true, total_cost: 1268, violations: [] });

    const [order] = await testDb.db.select().from(purchaseOrders);
    expect(order).toMatchObject({
      id: result.order_id,
      status: "draft",
      runId: run!.id,
      simDate: TODAY,
      totalCost: 1268,
    });
    const lines = await testDb.db.select().from(poLines);
    expect(lines.map((l) => [l.itemId, l.qty, l.unitCost, l.reason])).toEqual([
      [MILK, 18, 26, "Test reason"],
      [PANEER, 10, 80, "Test reason"],
    ]);
  });

  it("draft_purchase_order rejects a draft that breaks a rule", async () => {
    const result = await call("draft_purchase_order", milkOrder(24));
    expect(result).toMatchObject({ saved: false, order_id: null });
    expect(rules(result)).toContain("SHELF_LIFE");
    expect(await testDb.db.select().from(purchaseOrders)).toEqual([]);
  });

  it("draft_purchase_order requires a reason for every line", async () => {
    const result = await callRaw("draft_purchase_order", {
      supplier_id: 2,
      lines: [{ item_id: MILK, qty: 18, reason: "  " }],
    });
    expect(result.isError).toBe(true);
  });

  it("counts pending drafts as incoming stock", async () => {
    const order = { supplier_id: 5, lines: [line(RICE, 80)] };
    expect((await call("draft_purchase_order", order)).saved).toBe(true);
    // 50 on hand + 80 pending + 80 more would be above the maximum of 200
    expect(rules(await call("draft_purchase_order", order))).toEqual(["MAX_STOCK"]);
  });

  it("does not let two simultaneous drafts overspend the budget together", async () => {
    await testDb.db.update(settings).set({ weeklyBudget: 1_000 });
    const results = await Promise.all([
      call("draft_purchase_order", { supplier_id: 2, lines: [line(PANEER, 10)] }), // ₹800
      call("draft_purchase_order", { supplier_id: 5, lines: [line(RICE, 10)] }), // ₹520
    ]);
    expect(results.map((result) => result.saved).sort()).toEqual([false, true]);
  });

  it("only counts orders of the current week that were not rejected", async () => {
    const order = { supplierId: 5, totalCost: 10_000 };
    await testDb.db.insert(purchaseOrders).values([
      { ...order, simDate: "2017-09-24", status: "received" }, // the Sunday before
      { ...order, simDate: TODAY, status: "rejected" },
    ]);
    expect((await call("get_store_summary")).budget_used).toBe(0);
    await testDb.db
      .insert(purchaseOrders)
      .values({ ...order, simDate: "2017-09-25", status: "received" });
    expect((await call("get_store_summary")).budget_used).toBe(10_000);
  });

  it("stops a run that keeps creating drafts", async () => {
    await testDb.db.update(settings).set({ maxDraftsPerRun: 1 });
    const [run] = await testDb.db
      .insert(agentRuns)
      .values({ simDate: TODAY, trigger: "manual" })
      .returning();
    await call("draft_purchase_order", milkOrder(6), run!.id);
    const second = await callRaw("draft_purchase_order", milkOrder(6), run!.id);
    expect(second.isError).toBe(true);
    expect(second.content[0]!.text).toContain("maximum of 1 drafts");
  });

  it("rejects discontinued and invented items", async () => {
    await testDb.db.update(items).set({ active: false }).where(eq(items.id, RICE));
    const discontinued = { supplier_id: 5, lines: [line(RICE, 10)] };
    expect(rules(await call("draft_purchase_order", discontinued))).toContain("INACTIVE_ITEM");
    await testDb.db.update(items).set({ active: true }).where(eq(items.id, RICE));

    const invented = { supplier_id: 5, lines: [line(999, 10)] };
    expect(rules(await call("draft_purchase_order", invented))).toContain("UNKNOWN_ITEM");
  });

  it("list_orders explains why an item was ordered", async () => {
    await call("draft_purchase_order", milkOrder(18));
    await call("draft_purchase_order", { supplier_id: 5, lines: [line(RICE, 10)] });
    const { orders } = await call("list_orders", { item_id: MILK });
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ supplier: "Gokul Dairy Distributors", status: "draft" });
    expect(orders[0].lines[0]).toMatchObject({ qty: 18, reason: "Test reason" });
    expect((await call("list_orders", { status: "approved" })).orders).toEqual([]);
  });
});
