import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Rupee amounts are exact decimals in Postgres and plain numbers in TypeScript
const rupees = (name: string) => numeric(name, { precision: 12, scale: 2, mode: "number" });
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const poStatus = pgEnum("po_status", ["draft", "approved", "rejected", "received"]);
export const runTrigger = pgEnum("run_trigger", ["nightly", "manual", "eval"]);
export const runStatus = pgEnum("run_status", ["running", "succeeded", "failed", "timeout"]);

export const suppliers = pgTable("suppliers", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  leadTimeDays: integer("lead_time_days").notNull(),
  minOrderValue: rupees("min_order_value").notNull(),
});

export const items = pgTable("items", {
  id: integer("id").primaryKey(),
  kaggleItemId: integer("kaggle_item_id").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  unit: text("unit").notNull(),
  packSize: integer("pack_size").notNull(),
  unitCost: rupees("unit_cost").notNull(),
  shelfLifeDays: integer("shelf_life_days"), // null = non-perishable
  maxStock: integer("max_stock").notNull(),
  supplierId: integer("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  active: boolean("active").notNull().default(true),
});

/**
 * What happened in the shop each day.
 * Only qty_sold may reach the agent or the forecaster: a real shopkeeper never sees the customers
 * who left empty-handed. qty_demanded and lost_qty exist for evaluation and dashboard metrics.
 */
export const salesDaily = pgTable(
  "sales_daily",
  {
    date: date("date", { mode: "string" }).notNull(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    qtyDemanded: integer("qty_demanded").notNull(),
    qtySold: integer("qty_sold").notNull(),
    lostQty: integer("lost_qty").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.itemId] })],
);

/** Future demand waiting to be replayed, so the worker never reads the CSV at runtime. */
export const salesSource = pgTable(
  "sales_source",
  {
    date: date("date", { mode: "string" }).notNull(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    qtyDemanded: integer("qty_demanded").notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.itemId] })],
);

export const stockLevels = pgTable(
  "stock_levels",
  {
    itemId: integer("item_id")
      .primaryKey()
      .references(() => items.id),
    onHand: integer("on_hand").notNull(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [check("on_hand_not_negative", sql`${t.onHand} >= 0`)],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    simDate: date("sim_date", { mode: "string" }).notNull(),
    trigger: runTrigger("trigger").notNull(),
    status: runStatus("status").notNull().default("running"),
    startedAt: timestamptz("started_at").notNull().defaultNow(),
    finishedAt: timestamptz("finished_at"),
    numToolCalls: integer("num_tool_calls").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }).notNull().default(0),
    langfuseTraceId: text("langfuse_trace_id"),
    summary: text("summary"),
    error: text("error"),
  },
  (t) => [
    // The database, not the queue, guarantees that one night can never succeed twice
    uniqueIndex("one_succeeded_nightly_run_per_day")
      .on(t.simDate)
      .where(sql`${t.status} = 'succeeded' and ${t.trigger} = 'nightly'`),
  ],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: serial("id").primaryKey(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    status: poStatus("status").notNull().default("draft"),
    totalCost: rupees("total_cost").notNull(),
    // Null when the order was drafted from a chat (Claude Desktop) instead of an agent run
    runId: uuid("run_id").references(() => agentRuns.id),
    // created_at is real time; the weekly budget needs the simulated day
    simDate: date("sim_date", { mode: "string" }).notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    decidedAt: timestamptz("decided_at"),
    decidedNote: text("decided_note"),
  },
  (t) => [index("purchase_orders_sim_date_idx").on(t.simDate)],
);

export const poLines = pgTable(
  "po_lines",
  {
    id: serial("id").primaryKey(),
    poId: integer("po_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    qty: integer("qty").notNull(),
    unitCost: rupees("unit_cost").notNull(),
    reason: text("reason").notNull(),
    editedByOwner: boolean("edited_by_owner").notNull().default(false),
  },
  (t) => [index("po_lines_po_id_idx").on(t.poId)],
);

/** Always exactly one row (id = 1). */
export const settings = pgTable(
  "settings",
  {
    id: integer("id").primaryKey().default(1),
    weeklyBudget: rupees("weekly_budget").notNull(),
    // The last simulated day whose sales are complete
    simDate: date("sim_date", { mode: "string" }).notNull(),
    maxDraftsPerRun: integer("max_drafts_per_run").notNull(),
  },
  (t) => [check("settings_single_row", sql`${t.id} = 1`)],
);
