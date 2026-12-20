import { getSimDate } from "@stockpilot/core";
import { addDays, items, salesDaily } from "@stockpilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, between, eq, sum } from "drizzle-orm";
import { z } from "zod";
import { addTool, type ToolDeps } from "./tool.js";

export function registerGetSales(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "get_sales",
    description:
      "Units sold per day over the last N days, for one item or one whole category. On days when " +
      "an item ran out, sales can be lower than what customers wanted.",
    readOnly: true,
    input: {
      item_id: z.int().positive().optional().describe("Give either item_id or category"),
      category: z.string().optional().describe("For example: dairy, bakery, snacks, staples"),
      days: z.int().min(1).max(60).default(14),
    },
    output: {
      daily: z.array(z.object({ date: z.string(), qty_sold: z.int() })),
      total: z.int(),
      average_per_day: z.number(),
    },
    run: async (args, { db }) => {
      if ((args.item_id === undefined) === (args.category === undefined)) {
        throw new Error("Give either item_id or category, not both");
      }
      const today = await getSimDate(db);
      // Only qty_sold is selected. The demand columns in this table are for evaluation, because a
      // real shopkeeper never learns how many customers left empty-handed.
      const daily = await db
        .select({ date: salesDaily.date, qty_sold: sum(salesDaily.qtySold).mapWith(Number) })
        .from(salesDaily)
        .innerJoin(items, eq(items.id, salesDaily.itemId))
        .where(
          and(
            between(salesDaily.date, addDays(today, 1 - args.days), today),
            args.item_id === undefined
              ? eq(items.category, args.category!)
              : eq(items.id, args.item_id),
          ),
        )
        .groupBy(salesDaily.date)
        .orderBy(salesDaily.date);
      if (daily.length === 0) throw new Error("No sales found: check the item_id or category");

      const total = daily.reduce((units, day) => units + day.qty_sold, 0);
      return { daily, total, average_per_day: Number((total / daily.length).toFixed(1)) };
    },
  });
}
