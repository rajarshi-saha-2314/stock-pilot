// Shared by check_draft and draft_purchase_order, so both speak the same language to the agent.
import { draftSchema, violationSchema, type CheckResult, type Draft } from "@stockpilot/core";
import { z } from "zod";

export const checkOutput = {
  total_cost: z.number(),
  violations: z
    .array(violationSchema)
    .describe("Errors must be fixed. Warnings are advice and do not block the order."),
  adjusted_lines: z
    .array(z.object({ item_id: z.int(), qty: z.int() }))
    .describe("Nearest quantities that satisfy the per-item rules. The budget is not applied."),
};

export const formatCheck = (result: CheckResult) => ({
  total_cost: result.totalCost,
  violations: result.violations,
  adjusted_lines: result.adjustedLines.map((line) => ({ item_id: line.itemId, qty: line.qty })),
});

export function toDraft(args: {
  supplier_id: number;
  lines: { item_id: number; qty: number }[];
}): Draft {
  return draftSchema.parse({
    supplierId: args.supplier_id,
    lines: args.lines.map((line) => ({ itemId: line.item_id, qty: line.qty })),
  });
}
