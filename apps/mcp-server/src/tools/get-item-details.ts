import { items, suppliers } from "@stockpilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { addTool, type ToolDeps } from "./tool.js";

export function registerGetItemDetails(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "get_item_details",
    description:
      "Ordering facts per item: pack size, cost, shelf life, maximum stock, supplier and whether " +
      "it is still sold.",
    readOnly: true,
    input: { item_ids: z.array(z.int().positive()).min(1).max(50) },
    output: {
      items: z.array(
        z.object({
          item_id: z.int(),
          name: z.string(),
          category: z.string(),
          unit: z.string(),
          pack_size: z.int(),
          unit_cost: z.number().describe("Rupees per unit"),
          shelf_life_days: z.int().nullable().describe("Null means it does not expire"),
          max_stock: z.int(),
          active: z.boolean().describe("False means discontinued: it cannot be ordered"),
          supplier_id: z.int(),
          supplier_name: z.string(),
          supplier_lead_time_days: z.int(),
          supplier_min_order_value: z.number(),
        }),
      ),
    },
    run: async (args, { db }) => ({
      items: await db
        .select({
          item_id: items.id,
          name: items.name,
          category: items.category,
          unit: items.unit,
          pack_size: items.packSize,
          unit_cost: items.unitCost,
          shelf_life_days: items.shelfLifeDays,
          max_stock: items.maxStock,
          active: items.active,
          supplier_id: items.supplierId,
          supplier_name: suppliers.name,
          supplier_lead_time_days: suppliers.leadTimeDays,
          supplier_min_order_value: suppliers.minOrderValue,
        })
        .from(items)
        .innerJoin(suppliers, eq(suppliers.id, items.supplierId))
        .where(inArray(items.id, args.item_ids))
        .orderBy(items.id),
    }),
  });
}
