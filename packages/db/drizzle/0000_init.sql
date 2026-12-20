CREATE TYPE "public"."po_status" AS ENUM('draft', 'approved', 'rejected', 'received');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'succeeded', 'failed', 'timeout');--> statement-breakpoint
CREATE TYPE "public"."run_trigger" AS ENUM('nightly', 'manual', 'eval');--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sim_date" date NOT NULL,
	"trigger" "run_trigger" NOT NULL,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"num_tool_calls" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT 0 NOT NULL,
	"langfuse_trace_id" text,
	"summary" text,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" integer PRIMARY KEY NOT NULL,
	"kaggle_item_id" integer NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"unit" text NOT NULL,
	"pack_size" integer NOT NULL,
	"unit_cost" numeric(12, 2) NOT NULL,
	"shelf_life_days" integer,
	"max_stock" integer NOT NULL,
	"supplier_id" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "items_kaggle_item_id_unique" UNIQUE("kaggle_item_id")
);
--> statement-breakpoint
CREATE TABLE "po_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"po_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"qty" integer NOT NULL,
	"unit_cost" numeric(12, 2) NOT NULL,
	"reason" text NOT NULL,
	"edited_by_owner" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"supplier_id" integer NOT NULL,
	"status" "po_status" DEFAULT 'draft' NOT NULL,
	"total_cost" numeric(12, 2) NOT NULL,
	"run_id" uuid,
	"sim_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_note" text
);
--> statement-breakpoint
CREATE TABLE "sales_daily" (
	"date" date NOT NULL,
	"item_id" integer NOT NULL,
	"qty_demanded" integer NOT NULL,
	"qty_sold" integer NOT NULL,
	"lost_qty" integer NOT NULL,
	CONSTRAINT "sales_daily_date_item_id_pk" PRIMARY KEY("date","item_id")
);
--> statement-breakpoint
CREATE TABLE "sales_source" (
	"date" date NOT NULL,
	"item_id" integer NOT NULL,
	"qty_demanded" integer NOT NULL,
	CONSTRAINT "sales_source_date_item_id_pk" PRIMARY KEY("date","item_id")
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"weekly_budget" numeric(12, 2) NOT NULL,
	"sim_date" date NOT NULL,
	"max_drafts_per_run" integer NOT NULL,
	CONSTRAINT "settings_single_row" CHECK ("settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "stock_levels" (
	"item_id" integer PRIMARY KEY NOT NULL,
	"on_hand" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "on_hand_not_negative" CHECK ("stock_levels"."on_hand" >= 0)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"lead_time_days" integer NOT NULL,
	"min_order_value" numeric(12, 2) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_daily" ADD CONSTRAINT "sales_daily_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_source" ADD CONSTRAINT "sales_source_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_succeeded_nightly_run_per_day" ON "agent_runs" USING btree ("sim_date") WHERE "agent_runs"."status" = 'succeeded' and "agent_runs"."trigger" = 'nightly';--> statement-breakpoint
CREATE INDEX "po_lines_po_id_idx" ON "po_lines" USING btree ("po_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_sim_date_idx" ON "purchase_orders" USING btree ("sim_date");