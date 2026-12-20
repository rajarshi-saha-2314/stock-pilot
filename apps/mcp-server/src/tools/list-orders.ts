import { items, poLines, purchaseOrders, suppliers } from "@stockpilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { addTool, type ToolDeps } from "./tool.js";

const status = z.enum(["draft", "approved", "rejected", "received"]);

export function registerListOrders(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "list_orders",
    description:
      "List purchase orders, newest first, with the reason for every line. Use it to see what is " +
      "already pending, or to explain why something was ordered.",
    readOnly: true,
    input: {
      status: status.optional(),
      item_id: z.int().positive().optional().describe("Only orders that contain this item"),
      limit: z.int().min(1).max(50).default(20),
    },
    output: {
      orders: z.array(
        z.object({
          order_id: z.int(),
          supplier: z.string(),
          status,
          sim_date: z.string(),
          total_cost: z.number(),
          owner_note: z.string().nullable(),
          lines: z.array(
            z.object({
              item_id: z.int(),
              name: z.string(),
              qty: z.int(),
              unit_cost: z.number(),
              reason: z.string(),
              edited_by_owner: z.boolean(),
            }),
          ),
        }),
      ),
    },
    run: async (args, { db }) => {
      const withItem =
        args.item_id === undefined
          ? undefined
          : inArray(
              purchaseOrders.id,
              db.select({ id: poLines.poId }).from(poLines).where(eq(poLines.itemId, args.item_id)),
            );
      const orders = await db
        .select({ order: purchaseOrders, supplier: suppliers.name })
        .from(purchaseOrders)
        .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
        .where(and(args.status && eq(purchaseOrders.status, args.status), withItem))
        .orderBy(desc(purchaseOrders.id))
        .limit(args.limit);
      if (orders.length === 0) return { orders: [] };

      const lines = await db
        .select({ line: poLines, name: items.name })
        .from(poLines)
        .innerJoin(items, eq(items.id, poLines.itemId))
        .where(
          inArray(
            poLines.poId,
            orders.map(({ order }) => order.id),
          ),
        )
        .orderBy(poLines.id);

      return {
        orders: orders.map(({ order, supplier }) => ({
          order_id: order.id,
          supplier,
          status: order.status,
          sim_date: order.simDate,
          total_cost: order.totalCost,
          owner_note: order.decidedNote,
          lines: lines
            .filter(({ line }) => line.poId === order.id)
            .map(({ line, name }) => ({
              item_id: line.itemId,
              name,
              qty: line.qty,
              unit_cost: line.unitCost,
              reason: line.reason,
              edited_by_owner: line.editedByOwner,
            })),
        })),
      };
    },
  });
}
