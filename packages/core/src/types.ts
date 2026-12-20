import { z } from "zod";

/**
 * Every tool of the MCP server, and the complete allow-list of the agent.
 * Nothing here can approve, reject, edit or receive an order: those are human decisions.
 */
export const MCP_TOOL_NAMES = [
  "get_store_summary",
  "get_stock_levels",
  "get_sales",
  "get_forecast",
  "get_item_details",
  "check_draft",
  "draft_purchase_order",
  "list_orders",
] as const;

// --- A proposed order ---

export const draftLineSchema = z.object({
  itemId: z.int().positive(),
  // Zero and negative values pass here on purpose: checkDraft() explains them as NON_POSITIVE
  qty: z.int(),
});

export const draftSchema = z.object({
  supplierId: z.int().positive(),
  lines: z
    .array(draftLineSchema)
    .min(1)
    // Two lines for one item could each pass MAX_STOCK while breaking it together
    .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, {
      message: "Each item may appear only once per draft",
    }),
});

export type DraftLine = z.infer<typeof draftLineSchema>;
export type Draft = z.infer<typeof draftSchema>;

// --- What the rules need to know about the shop ---

export interface ItemContext {
  id: number;
  name: string;
  supplierId: number;
  packSize: number;
  unitCost: number;
  shelfLifeDays: number | null;
  maxStock: number;
  active: boolean;
  onHand: number;
  /** Units already on order but not yet received. */
  incoming: number;
  /** Forecast units per day, starting tomorrow. */
  dailyForecast: number[];
}

export interface ConstraintContext {
  weeklyBudget: number;
  /** Value of this week's other orders: pending, approved and received. */
  committedThisWeek: number;
  supplierMinOrderValue: number;
  items: ItemContext[];
}

// --- The result of a check ---

export const ruleSchema = z.enum([
  "BUDGET",
  "PACK_SIZE",
  "SHELF_LIFE",
  "MAX_STOCK",
  "INACTIVE_ITEM",
  "SUPPLIER_MIN",
  "NON_POSITIVE",
  "UNKNOWN_ITEM",
  "WRONG_SUPPLIER",
]);

export const violationSchema = z.object({
  rule: ruleSchema,
  severity: z.enum(["error", "warning"]),
  itemId: z.int().optional(),
  message: z.string(),
});

export const checkResultSchema = z.object({
  /** True when there are no errors. Warnings do not block an order. */
  ok: z.boolean(),
  violations: z.array(violationSchema),
  /** The closest quantities that satisfy every per-item rule. Budget is not applied here. */
  adjustedLines: z.array(draftLineSchema),
  totalCost: z.number(),
});

export type Rule = z.infer<typeof ruleSchema>;
export type Violation = z.infer<typeof violationSchema>;
export type CheckResult = z.infer<typeof checkResultSchema>;
