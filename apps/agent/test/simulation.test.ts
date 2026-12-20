import type { GetForecast } from "@stockpilot/core";
import {
  agentRuns,
  items,
  poLines,
  purchaseOrders,
  settings,
  stockLevels,
  type Db,
} from "@stockpilot/db";
import { seed } from "@stockpilot/db/seed";
import { createTestDb, postgresAvailable, recreateDatabase } from "@stockpilot/db/testing";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAgentPolicy, reorderPointPolicy, reviewDrafts } from "../scripts/policies.js";
import { Shelf } from "../scripts/shelf.js";
import { updateSection } from "../scripts/sim-report.js";
import { measureAgent, simulate } from "../scripts/simulation.js";
import { config, init, stream, success } from "./fake-sdk.js";

const MILK = 15; // lasts 2 days
const RICE = 7; // supplier 5, delivers after 3 days, ₹52, keeps

describe("Shelf", () => {
  it("sells the oldest units first and throws away the rest when they expire", () => {
    const shelf = new Shelf();
    shelf.add(MILK, 10, "2017-10-01", 2); // may be sold on the 1st and the 2nd
    shelf.sell(MILK, 4);
    expect(shelf.expire("2017-10-01").size).toBe(0);

    shelf.add(MILK, 10, "2017-10-02", 2);
    shelf.sell(MILK, 5); // all from the first batch, which has 1 unit left
    expect(shelf.expire("2017-10-02").get(MILK)).toBe(1);
    expect(shelf.expire("2017-10-03").get(MILK)).toBe(10);
    expect(shelf.expire("2017-10-04").size).toBe(0); // counted once
  });

  it("never expires goods without a shelf life", () => {
    const shelf = new Shelf();
    shelf.add(RICE, 10, "2017-10-01", null);
    expect(shelf.expire("2027-10-01").size).toBe(0);
  });
});

describe("updateSection", () => {
  it("replaces its own section and leaves the others alone", () => {
    const once = updateSection("# Results\n\nForecast table\n", "first");
    const twice = updateSection(once, "second");
    expect(twice).toContain("Forecast table");
    expect(twice).toContain("second");
    expect(twice).not.toContain("first");
  });
});

describe.skipIf(!(await postgresAvailable()))("simulation", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;

  async function freshShop() {
    await testDb?.drop();
    testDb = await createTestDb("simulation");
    db = testDb.db;
    await seed(db, { mode: "fixture", startDate: "2017-10-01" });
  }
  beforeEach(freshShop, 30_000);
  afterAll(() => testDb?.drop());

  const getForecast: GetForecast = async (itemIds, asOfDate) => ({
    model_version: "fake",
    as_of_date: asOfDate,
    forecasts: itemIds.map((item_id) => ({
      item_id,
      daily: Array.from({ length: 7 }, () => ({ date: asOfDate, qty: 10 })),
      total: 70,
    })),
  });

  async function saveOrder(qty: number, simDate: string, status: "draft" | "approved") {
    const [order] = await db
      .insert(purchaseOrders)
      .values({ supplierId: 5, totalCost: qty * 52, simDate, status })
      .returning();
    await db
      .insert(poLines)
      .values({ poId: order!.id, itemId: RICE, qty, unitCost: 52, reason: "Test" });
    return order!.id;
  }

  it("loses far fewer sales with the reorder point than without any orders", async () => {
    const idle = await simulate(db, async () => {}, 10);
    await freshShop();
    const baseline = await simulate(db, reorderPointPolicy, 10);

    expect(idle).toMatchObject({ firstDay: "2017-10-01", lastDay: "2017-10-10", orderedValue: 0 });
    expect(baseline.demandUnits).toBe(idle.demandUnits); // both met the same customers
    expect(baseline.lostUnits).toBeLessThan(idle.lostUnits / 2);
    expect(baseline.weeks).toBe(3); // 1 October 2017 was a Sunday
  }, 60_000);

  it("delivers an order after the supplier's lead time", async () => {
    await db.update(stockLevels).set({ onHand: 0 });
    const stockPerNight: number[] = [];
    await simulate(
      db,
      async () => {
        const [rice] = await db.select().from(stockLevels).where(eq(stockLevels.itemId, RICE));
        stockPerNight.push(rice!.onHand);
        if (stockPerNight.length === 1) await saveOrder(500, "2017-10-01", "approved");
      },
      4,
    );
    // Ordered on the evening of the 1st, on sale from the 4th
    expect(stockPerNight.slice(0, 3)).toEqual([0, 0, 0]);
    expect(stockPerNight[3]).toBeGreaterThan(0);
  });

  it("approves only drafts that pass the rules", async () => {
    await db.update(stockLevels).set({ onHand: 0 });
    await db.update(settings).set({ weeklyBudget: 1000 });
    const tooExpensive = await saveOrder(100, "2017-09-30", "draft");
    await reviewDrafts(db, getForecast);
    const fine = await saveOrder(10, "2017-09-30", "draft");
    await reviewDrafts(db, getForecast);

    const orders = await db.select().from(purchaseOrders);
    const statusOf = (id: number) => orders.find((order) => order.id === id)?.status;
    expect(statusOf(tooExpensive)).toBe("rejected");
    expect(statusOf(fine)).toBe("approved");
  });

  it("records agent runs as eval runs and counts valid first drafts", async () => {
    const message = (type: string, block: Record<string, unknown>) =>
      ({ type, message: { content: [block] } }) as unknown as SDKMessage;
    const draft = (id: string, supplier_id: number) =>
      message("assistant", {
        type: "tool_use",
        id,
        name: "mcp__stockpilot__draft_purchase_order",
        input: { supplier_id },
      });
    const answer = (id: string, saved: boolean) =>
      message("user", {
        type: "tool_result",
        tool_use_id: id,
        content: [{ type: "text", text: JSON.stringify({ saved, order_id: null }) }],
      });
    // Supplier 1 is right at once. Supplier 2 needs a second try, which does not count.
    const night = () =>
      stream(
        init(),
        draft("a", 1),
        answer("a", true),
        draft("b", 2),
        answer("b", false),
        draft("c", 2),
        answer("c", true),
        success(),
      );
    const { policy, firstDrafts } = createAgentPolicy(config, getForecast, undefined, night);
    await simulate(db, policy, 2);

    const runs = await db.select().from(agentRuns);
    expect(runs.map((run) => run.trigger)).toEqual(["eval", "eval"]);
    expect(await measureAgent(db, config.model, firstDrafts)).toMatchObject({
      runs: 2,
      failedRuns: 0,
      toolCallsPerRun: 3,
      firstDrafts: 4,
      validFirstDrafts: 2,
    });
  });

  it("stops when the very first agent run fails", async () => {
    const { policy } = createAgentPolicy(config, getForecast, undefined, () => stream());
    await expect(simulate(db, policy, 14)).rejects.toThrow("The first agent run ended as failed");
  });

  it("keeps working after its database was dropped and created again", async () => {
    await db.select().from(items); // leaves an idle connection in the pool
    const fresh = await recreateDatabase(testDb.url);
    await fresh.close();
    expect(await db.select().from(items)).toEqual([]); // the old pool connected again
  });
});
