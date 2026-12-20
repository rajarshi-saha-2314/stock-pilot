import { getCommittedInWeek, getInventory } from "@stockpilot/core";
import { purchaseOrders, settings, startOfWeek } from "@stockpilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { addTool, type ToolDeps } from "./tool.js";

export function registerGetStoreSummary(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "get_store_summary",
    description:
      "Start here. Today's simulated date, the weekly budget (used and left), how many items are " +
      "low on stock, and how many drafts wait for the owner.",
    readOnly: true,
    input: {},
    output: {
      sim_date: z.string().describe("The last finished day. Forecasts start the day after."),
      week_start: z.string().describe("Budget weeks run Monday to Sunday"),
      weekly_budget: z.number(),
      budget_used: z.number().describe("Pending, approved and received orders of this week"),
      budget_left: z.number(),
      low_stock_items: z.int(),
      pending_drafts: z.int(),
    },
    run: async (_args, { db, getForecast }) => {
      const [config] = await db.select().from(settings);
      if (!config) throw new Error("The database is not seeded");
      const used = await getCommittedInWeek(db, config.simDate);
      const [drafts] = await db
        .select({ n: count() })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.status, "draft"));
      const inventory = await getInventory(db, getForecast);
      return {
        sim_date: config.simDate,
        week_start: startOfWeek(config.simDate),
        weekly_budget: config.weeklyBudget,
        budget_used: used,
        budget_left: config.weeklyBudget - used,
        low_stock_items: inventory.filter((row) => row.isLow).length,
        pending_drafts: drafts?.n ?? 0,
      };
    },
  });
}
