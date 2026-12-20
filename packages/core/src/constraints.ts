// The shop's ordering rules. Pure functions: no database, no network and no LLM, so the same
// checks give the same answer for the agent, the dashboard and the tests.
import type {
  CheckResult,
  ConstraintContext,
  Draft,
  DraftLine,
  ItemContext,
  Violation,
} from "./types.js";

export function roundToPack(qty: number, packSize: number): number {
  return Math.ceil(qty / packSize) * packSize;
}

/** Removes floating point noise such as 0.30000000000000004 from rupee amounts. */
const toPaise = (rupees: number) => Math.round(rupees * 100) / 100;

const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

function roundDownToPack(qty: number, packSize: number): number {
  return Math.max(0, Math.floor(qty / packSize) * packSize);
}

/** Expected sales over a period. Beyond the forecast horizon, assume the average day continues. */
export function demandOverDays(dailyForecast: number[], days: number): number {
  if (dailyForecast.length === 0) return 0;
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const average = sum(dailyForecast) / dailyForecast.length;
  const daysBeyondForecast = Math.max(0, days - dailyForecast.length);
  return sum(dailyForecast.slice(0, days)) + average * daysBeyondForecast;
}

/** Units that can still be ordered without overfilling the shelf. */
function roomUnderMaxStock(item: ItemContext): number {
  return item.maxStock - item.onHand - item.incoming;
}

/** Units that can still be ordered and sold before they expire. */
function roomUnderShelfLife(item: ItemContext): number {
  if (item.shelfLifeDays === null) return Infinity;
  return demandOverDays(item.dailyForecast, item.shelfLifeDays) - item.onHand;
}

function checkLine(line: DraftLine, item: ItemContext, supplierId: number): Violation[] {
  const violations: Violation[] = [];
  const fail = (rule: Violation["rule"], message: string) =>
    violations.push({
      rule,
      severity: "error",
      itemId: item.id,
      message: `${item.name}: ${message}`,
    });

  if (item.supplierId !== supplierId) {
    fail("WRONG_SUPPLIER", `is sold by supplier ${item.supplierId}, not supplier ${supplierId}`);
  }
  if (!item.active) fail("INACTIVE_ITEM", "is discontinued and cannot be ordered");
  if (line.qty <= 0) {
    fail("NON_POSITIVE", `quantity must be more than 0, got ${line.qty}`);
    return violations; // the remaining rules make no sense without a real quantity
  }
  if (line.qty % item.packSize !== 0) {
    const suggestion = roundToPack(line.qty, item.packSize);
    fail("PACK_SIZE", `${line.qty} is not a multiple of ${item.packSize}; try ${suggestion}`);
  }
  if (line.qty > roomUnderShelfLife(item)) {
    const demand = demandOverDays(item.dailyForecast, item.shelfLifeDays!);
    fail(
      "SHELF_LIFE",
      `${item.onHand} on hand + ${line.qty} ordered is more than the ${demand.toFixed(1)} ` +
        `units expected to sell within its ${item.shelfLifeDays}-day shelf life`,
    );
  }
  if (line.qty > roomUnderMaxStock(item)) {
    fail(
      "MAX_STOCK",
      `${item.onHand} on hand + ${item.incoming} incoming + ${line.qty} ordered ` +
        `is more than the maximum of ${item.maxStock}`,
    );
  }
  return violations;
}

/** The nearest allowed quantity: whole packs, then no more than the shelf and expiry allow. */
function adjustLine(line: DraftLine, item: ItemContext): DraftLine {
  const limit = Math.min(roomUnderMaxStock(item), roomUnderShelfLife(item));
  const wanted = roundToPack(line.qty, item.packSize);
  return {
    itemId: line.itemId,
    qty: wanted <= limit ? wanted : roundDownToPack(limit, item.packSize),
  };
}

/** Check a draft against every rule. All problems are reported at once, so one fix is enough. */
export function checkDraft(draft: Draft, context: ConstraintContext): CheckResult {
  const itemsById = new Map(context.items.map((item) => [item.id, item]));
  const violations: Violation[] = [];
  const adjustedLines: DraftLine[] = [];
  let totalCost = 0;

  for (const line of draft.lines) {
    const item = itemsById.get(line.itemId);
    if (!item) {
      violations.push({
        rule: "UNKNOWN_ITEM",
        severity: "error",
        itemId: line.itemId,
        message: `Item ${line.itemId} does not exist`,
      });
      continue;
    }
    violations.push(...checkLine(line, item, draft.supplierId));
    // A negative quantity must not free up budget for the other lines
    totalCost += Math.max(0, line.qty) * item.unitCost;

    if (item.active && item.supplierId === draft.supplierId && line.qty > 0) {
      const adjusted = adjustLine(line, item);
      if (adjusted.qty > 0) adjustedLines.push(adjusted);
    }
  }
  totalCost = toPaise(totalCost);

  const budgetLeft = toPaise(context.weeklyBudget - context.committedThisWeek);
  if (totalCost > budgetLeft) {
    violations.push({
      rule: "BUDGET",
      severity: "error",
      message: `This draft costs ${rupees(totalCost)} but only ${rupees(Math.max(0, budgetLeft))} of the weekly budget is left`,
    });
  }
  if (totalCost < context.supplierMinOrderValue) {
    violations.push({
      rule: "SUPPLIER_MIN",
      severity: "warning",
      message: `This draft costs ${rupees(totalCost)}, below the supplier's minimum of ${rupees(context.supplierMinOrderValue)}`,
    });
  }

  const ok = !violations.some((violation) => violation.severity === "error");
  return { ok, violations, adjustedLines, totalCost };
}
