"use server";
// The only code that can approve, reject, edit or receive an order. Each action runs on the server,
// validates its form input and leaves the decision logic to lib/orders.ts.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requestJob } from "../lib/agent-service";
import { db } from "../lib/db";
import {
  approveOrder,
  editLine,
  receiveOrder,
  rejectOrder,
  setWeeklyBudget,
  type ActionResult,
} from "../lib/orders";
import { getForecast } from "../lib/queries";

const id = z.coerce.number().int().positive();

async function handle<Schema extends z.ZodType>(
  schema: Schema,
  form: FormData,
  run: (input: z.output<Schema>) => Promise<ActionResult>,
): Promise<ActionResult> {
  const input = schema.safeParse(Object.fromEntries(form));
  if (!input.success) return { ok: false, message: input.error.issues[0]!.message };
  try {
    const result = await run(input.data);
    revalidatePath("/", "layout"); // budget and stock appear on several pages
    return result;
  } catch (error) {
    console.error("Action failed:", error);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

type Previous = ActionResult | null; // passed in by useActionState, not needed here

export const approveAction = async (_: Previous, form: FormData) =>
  handle(z.object({ orderId: id }), form, (input) => approveOrder(db, getForecast, input.orderId));

export const rejectAction = async (_: Previous, form: FormData) =>
  handle(z.object({ orderId: id, note: z.string().trim().max(500) }), form, (input) =>
    rejectOrder(db, input.orderId, input.note),
  );

export const editLineAction = async (_: Previous, form: FormData) =>
  handle(
    z.object({
      lineId: id,
      qty: z.coerce
        .number("Enter a whole number")
        .int("Enter a whole number")
        .min(1, "The quantity must be at least 1. Reject the order to cancel it.")
        .max(100_000, "That is too much"),
    }),
    form,
    (input) => editLine(db, getForecast, input.lineId, input.qty),
  );

export const receiveAction = async (_: Previous, form: FormData) =>
  handle(z.object({ orderId: id }), form, (input) => receiveOrder(db, input.orderId));

export const saveBudgetAction = async (_: Previous, form: FormData) =>
  handle(
    z.object({
      weeklyBudget: z.coerce
        .number("Enter an amount in rupees")
        .min(0, "The budget cannot be negative")
        .max(10_000_000, "That is more than ₹1 crore"),
    }),
    form,
    (input) => setWeeklyBudget(db, input.weeklyBudget),
  );

export const advanceDayAction = async (_: Previous, form: FormData) =>
  handle(z.object({}), form, () => requestJob("advance-day"));

export const runAgentAction = async (_: Previous, form: FormData) =>
  handle(z.object({}), form, () => requestJob("run-agent"));
