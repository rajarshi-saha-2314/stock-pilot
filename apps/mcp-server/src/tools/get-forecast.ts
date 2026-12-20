import { getSimDate } from "@stockpilot/core";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { addTool, type ToolDeps } from "./tool.js";

export function registerGetForecast(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "get_forecast",
    description:
      "Forecast units per day for the next 7 days, plus the total. For perishables, add up only " +
      "as many days as the shelf life.",
    readOnly: true,
    input: { item_ids: z.array(z.int().positive()).min(1).max(50) },
    output: {
      as_of_date: z.string(),
      forecasts: z.array(
        z.object({
          item_id: z.int(),
          daily: z.array(z.object({ date: z.string(), qty: z.number() })),
          total: z.number(),
        }),
      ),
    },
    run: async (args, { db, getForecast }) => getForecast(args.item_ids, await getSimDate(db)),
  });
}
