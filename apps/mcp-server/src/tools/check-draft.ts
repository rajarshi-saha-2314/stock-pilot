import { checkDraft, getDailyForecasts, loadConstraintContext } from "@stockpilot/core";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkOutput, formatCheck, toDraft } from "./draft-format.js";
import { addTool, type ToolDeps } from "./tool.js";

export function registerCheckDraft(server: McpServer, deps: ToolDeps): void {
  addTool(server, deps, {
    name: "check_draft",
    description:
      "Test an order for one supplier against the shop's rules (budget, pack size, shelf life, " +
      "maximum stock) without saving it. Use this before draft_purchase_order.",
    readOnly: true,
    input: {
      supplier_id: z.int().positive(),
      lines: z
        .array(z.object({ item_id: z.int().positive(), qty: z.int() }))
        .min(1)
        .max(50),
    },
    output: { ok: z.boolean(), budget_left: z.number(), ...checkOutput },
    run: async (args, { db, getForecast }) => {
      const draft = toDraft(args);
      const itemIds = draft.lines.map((line) => line.itemId);
      const forecasts = await getDailyForecasts(db, getForecast, itemIds);
      const context = await loadConstraintContext(db, draft, forecasts);
      const result = checkDraft(draft, context);
      return {
        ok: result.ok,
        budget_left: context.weeklyBudget - context.committedThisWeek,
        ...formatCheck(result),
      };
    },
  });
}
