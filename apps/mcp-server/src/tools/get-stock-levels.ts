import { getInventory } from "@stockpilot/core";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { addTool, type ToolDeps } from "./tool.js";

export function registerGetStockLevels(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "get_stock_levels",
    description:
      "Stock per active item with its 7-day forecast, emptiest shelves first. `incoming` is " +
      "already on order (pending drafts included), so do not order it again.",
    readOnly: true,
    input: {
      low_only: z
        .boolean()
        .default(false)
        .describe("Only items with less than 3 days of forecast demand on hand"),
    },
    output: {
      items: z.array(
        z.object({
          item_id: z.int(),
          name: z.string(),
          category: z.string(),
          supplier_id: z.int(),
          on_hand: z.int(),
          incoming: z.int(),
          forecast_7_days: z.number(),
          days_of_cover: z.number().nullable(),
          low: z.boolean(),
        }),
      ),
    },
    run: async (args, { db, getForecast }) => {
      const inventory = await getInventory(db, getForecast);
      return {
        items: inventory
          .filter((row) => row.isLow || !args.low_only)
          .map((row) => ({
            item_id: row.itemId,
            name: row.name,
            category: row.category,
            supplier_id: row.supplierId,
            on_hand: row.onHand,
            incoming: row.incoming,
            forecast_7_days: row.forecast7Days,
            days_of_cover: row.daysOfCover,
            low: row.isLow,
          })),
      };
    },
  });
}
