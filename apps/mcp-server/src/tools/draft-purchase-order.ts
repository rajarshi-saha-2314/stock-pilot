import {
  checkDraft,
  getDailyForecasts,
  loadConstraintContext,
  type CheckResult,
} from "@stockpilot/core";
import { poLines, purchaseOrders, settings } from "@stockpilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { checkOutput, formatCheck, toDraft } from "./draft-format.js";
import { addTool, type ToolDeps } from "./tool.js";

export function registerDraftPurchaseOrder(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "draft_purchase_order",
    description:
      "Save a purchase order draft for one supplier. The shop owner reviews it later; this does " +
      "not place an order. The rules of check_draft run again: if any error is found, nothing is " +
      "saved and the violations are returned so you can fix the quantities and call again.",
    readOnly: false,
    input: {
      supplier_id: z.int().positive(),
      lines: z
        .array(
          z.object({
            item_id: z.int().positive(),
            qty: z.int().describe("Units, not packs. Must be a multiple of the pack size."),
            reason: z
              .string()
              .trim()
              .min(1)
              .max(300)
              .describe("Why this quantity: forecast, stock on hand, shelf life, pack size"),
          }),
        )
        .min(1)
        .max(50),
    },
    output: {
      saved: z.boolean(),
      order_id: z.int().nullable(),
      ...checkOutput,
    },
    run: async (args, { db, getForecast, runId }) => {
      const draft = toDraft(args);
      const forecasts = await getDailyForecasts(
        db,
        getForecast,
        draft.lines.map((line) => line.itemId),
      );

      return db.transaction(async (tx) => {
        // Claude may draft for several suppliers at once. Holding this lock makes the drafts take
        // turns, so two of them cannot both spend the last of the budget.
        const [config] = await tx.select().from(settings).for("update");
        if (!config) throw new Error("The database is not seeded");

        if (runId) {
          const [drafted] = await tx
            .select({ n: count() })
            .from(purchaseOrders)
            .where(eq(purchaseOrders.runId, runId));
          if ((drafted?.n ?? 0) >= config.maxDraftsPerRun) {
            throw new Error(
              `This run already saved its maximum of ${config.maxDraftsPerRun} drafts`,
            );
          }
        }

        const context = await loadConstraintContext(tx, draft, forecasts);
        const result: CheckResult = checkDraft(draft, context);
        if (!result.ok) return { saved: false, order_id: null, ...formatCheck(result) };

        const [order] = await tx
          .insert(purchaseOrders)
          .values({
            supplierId: draft.supplierId,
            totalCost: result.totalCost,
            runId: runId ?? null,
            simDate: config.simDate,
          })
          .returning({ id: purchaseOrders.id });
        const unitCosts = new Map(context.items.map((item) => [item.id, item.unitCost]));
        await tx.insert(poLines).values(
          args.lines.map((line) => ({
            poId: order!.id,
            itemId: line.item_id,
            qty: line.qty,
            unitCost: unitCosts.get(line.item_id)!,
            reason: line.reason,
          })),
        );
        return { saved: true, order_id: order!.id, ...formatCheck(result) };
      });
    },
  });
}
