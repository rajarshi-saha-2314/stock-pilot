// The two ways of ordering that the simulation compares.
import {
  checkDraft,
  getDailyForecasts,
  getIncoming,
  getSimDate,
  loadConstraintContext,
  roundToPack,
  type GetForecast,
} from "@stockpilot/core";
import {
  addDays,
  items,
  poLines,
  purchaseOrders,
  salesDaily,
  stockLevels,
  type Db,
} from "@stockpilot/db";
import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { avg, eq, gt } from "drizzle-orm";
import type { AgentConfig } from "../src/config.js";
import { runAgent, type AgentRun, type Query } from "../src/run-agent.js";

/** Decides what to order at the end of the current simulated day. */
export type Policy = (db: Db) => Promise<void>;

const REORDER_BELOW_DAYS = 3;
const ORDER_UP_TO_DAYS = 7;
const AVERAGE_OVER_DAYS = 28;

/**
 * Baseline: when stock falls below 3 days of average sales, order back up to 7 days.
 * This is a plain rule of thumb. It knows nothing about budget, shelf life or weekdays.
 */
export const reorderPointPolicy: Policy = async (db) => {
  const simDate = await getSimDate(db);
  const averages = await db
    .select({ itemId: salesDaily.itemId, perDay: avg(salesDaily.qtySold).mapWith(Number) })
    .from(salesDaily)
    .where(gt(salesDaily.date, addDays(simDate, -AVERAGE_OVER_DAYS)))
    .groupBy(salesDaily.itemId);
  const perDay = new Map(averages.map((row) => [row.itemId, row.perDay]));
  const incoming = await getIncoming(db);
  const stock = await db
    .select({ item: items, onHand: stockLevels.onHand })
    .from(items)
    .innerJoin(stockLevels, eq(stockLevels.itemId, items.id))
    .where(eq(items.active, true));

  const bySupplier = new Map<number, { itemId: number; qty: number; unitCost: number }[]>();
  for (const { item, onHand } of stock) {
    const daily = perDay.get(item.id) ?? 0;
    const available = onHand + (incoming.get(item.id) ?? 0);
    if (available >= daily * REORDER_BELOW_DAYS) continue;
    const qty = roundToPack(daily * ORDER_UP_TO_DAYS - available, item.packSize);
    const line = { itemId: item.id, qty, unitCost: item.unitCost };
    bySupplier.set(item.supplierId, [...(bySupplier.get(item.supplierId) ?? []), line]);
  }

  for (const [supplierId, lines] of bySupplier) {
    const totalCost = lines.reduce((sum, line) => sum + line.qty * line.unitCost, 0);
    const [order] = await db
      .insert(purchaseOrders)
      .values({ supplierId, totalCost, simDate, status: "approved" })
      .returning();
    await db
      .insert(poLines)
      .values(lines.map((line) => ({ ...line, poId: order!.id, reason: "Reorder point" })));
  }
};

/** Counts how often the first draft for a supplier in a run was accepted without corrections. */
export class FirstDraftCounter {
  total = 0;
  valid = 0;

  /** Wrap the SDK, so that its messages can be read while they pass through. */
  watch(startQuery: Query): Query {
    return (params) => this.count(startQuery(params));
  }

  private async *count(messages: AsyncIterable<SDKMessage>): AsyncGenerator<SDKMessage> {
    const suppliers = new Set<number>();
    const firstCalls = new Set<string>();
    for await (const message of messages) {
      if (message.type === "assistant") {
        for (const block of message.message.content) {
          if (block.type !== "tool_use") continue;
          if (block.name !== "mcp__stockpilot__draft_purchase_order") continue;
          const { supplier_id } = block.input as { supplier_id: number };
          if (!suppliers.has(supplier_id)) firstCalls.add(block.id);
          suppliers.add(supplier_id);
        }
      }
      if (message.type === "user" && Array.isArray(message.message.content)) {
        for (const block of message.message.content) {
          if (block.type !== "tool_result" || !firstCalls.has(block.tool_use_id)) continue;
          this.total++;
          if (wasSaved(block.content)) this.valid++;
        }
      }
      yield message;
    }
  }
}

/** The tool answers with JSON text. An error message is not JSON, and counts as not saved. */
function wasSaved(content: unknown): boolean {
  const text =
    typeof content === "string"
      ? content
      : (content as { text?: string }[]).map((part) => part.text ?? "").join("");
  try {
    return (JSON.parse(text) as { saved?: boolean }).saved === true;
  } catch {
    return false;
  }
}

/** Plays the owner: approves a draft only if it passes every rule, and rejects it otherwise. */
export async function reviewDrafts(db: Db, getForecast: GetForecast): Promise<void> {
  const drafts = await db.select().from(purchaseOrders).where(eq(purchaseOrders.status, "draft"));
  for (const order of drafts) {
    const lines = await db.select().from(poLines).where(eq(poLines.poId, order.id));
    const draft = {
      supplierId: order.supplierId,
      lines: lines.map(({ itemId, qty }) => ({ itemId, qty })),
    };
    const forecasts = await getDailyForecasts(
      db,
      getForecast,
      lines.map((line) => line.itemId),
    );
    const saved = { orderId: order.id, simDate: order.simDate };
    const { ok } = checkDraft(draft, await loadConstraintContext(db, draft, forecasts, saved));
    await db
      .update(purchaseOrders)
      .set({ status: ok ? "approved" : "rejected", decidedAt: new Date() })
      .where(eq(purchaseOrders.id, order.id));
  }
}

/** The real agent drafts through the real MCP server, then the automatic owner reviews. */
export function createAgentPolicy(
  config: AgentConfig,
  getForecast: GetForecast,
  onRun: (run: AgentRun) => void = () => {},
  startQuery: Query = query,
) {
  const firstDrafts = new FirstDraftCounter();
  let isFirstRun = true;
  const policy: Policy = async (db) => {
    const run = await runAgent(db, "eval", config, firstDrafts.watch(startQuery));
    onRun(run);
    // A wrong key or address fails every time. Stop instead of simulating two weeks of nothing.
    if (isFirstRun && run.status !== "succeeded") {
      throw new Error(`The first agent run ended as ${run.status}: ${run.error}`);
    }
    isFirstRun = false;
    await reviewDrafts(db, getForecast);
  };
  return { policy, firstDrafts };
}
