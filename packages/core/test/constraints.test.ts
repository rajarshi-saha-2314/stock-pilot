import { describe, expect, it } from "vitest";
import { checkDraft, demandOverDays, roundToPack } from "../src/constraints.js";
import { draftSchema, type ConstraintContext, type ItemContext } from "../src/types.js";

const flat = (perDay: number) => Array<number>(7).fill(perDay);

const rice: ItemContext = {
  id: 1,
  name: "Rice",
  supplierId: 5,
  packSize: 10,
  unitCost: 50,
  shelfLifeDays: null,
  maxStock: 100,
  active: true,
  onHand: 20,
  incoming: 0,
  dailyForecast: flat(10),
};
// Sells 10 a day and lasts 4 days, so at most 40 can be in the shop
const bread: ItemContext = {
  ...rice,
  id: 2,
  name: "Bread",
  packSize: 5,
  unitCost: 30,
  shelfLifeDays: 4,
  maxStock: 80,
  onHand: 10,
};

/** Check a draft of [item, qty] pairs. By default, budget and supplier minimum are no obstacle. */
function check(lines: [ItemContext, number][], context: Partial<ConstraintContext> = {}) {
  return checkDraft(
    { supplierId: 5, lines: lines.map(([item, qty]) => ({ itemId: item.id, qty })) },
    {
      weeklyBudget: 100_000,
      committedThisWeek: 0,
      supplierMinOrderValue: 0,
      items: lines.map(([item]) => item),
      ...context,
    },
  );
}
const rules = (result: ReturnType<typeof check>) => result.violations.map((v) => v.rule);

describe("helpers", () => {
  it("rounds up to whole packs", () => {
    expect([1, 6, 7, 0].map((qty) => roundToPack(qty, 6))).toEqual([6, 6, 12, 0]);
  });

  it("sums the forecast within the horizon and extends it with the average", () => {
    expect(demandOverDays([1, 2, 3], 2)).toBe(3);
    expect(demandOverDays([1, 2, 3], 5)).toBe(10); // 6 + two average days of 2
    expect(demandOverDays([], 5)).toBe(0);
  });
});

describe("BUDGET", () => {
  it("allows spending exactly what is left", () => {
    expect(check([[rice, 20]], { weeklyBudget: 1000 }).ok).toBe(true);
  });
  it("rejects a draft that costs more than the budget", () => {
    expect(rules(check([[rice, 20]], { weeklyBudget: 999 }))).toEqual(["BUDGET"]);
  });
  it("counts what this week's other orders already use", () => {
    const result = check([[rice, 20]], { weeklyBudget: 5000, committedThisWeek: 4500 });
    expect(rules(result)).toEqual(["BUDGET"]);
  });
  it("adds up all lines", () => {
    const lines: [ItemContext, number][] = [
      [rice, 10],
      [bread, 10],
    ];
    expect(check(lines, { weeklyBudget: 800 }).totalCost).toBe(800);
    expect(check(lines, { weeklyBudget: 800 }).ok).toBe(true);
    expect(check(lines, { weeklyBudget: 799 }).ok).toBe(false);
  });
});

describe("PACK_SIZE", () => {
  it("accepts whole packs", () => {
    expect(check([[rice, 30]]).ok).toBe(true);
  });
  it("rejects a broken pack and suggests rounding up", () => {
    const result = check([[rice, 21]]);
    expect(rules(result)).toEqual(["PACK_SIZE"]);
    expect(result.adjustedLines).toEqual([{ itemId: 1, qty: 30 }]);
  });
  it("rejects less than one pack", () => {
    expect(check([[rice, 1]]).adjustedLines).toEqual([{ itemId: 1, qty: 10 }]);
  });
});

describe("SHELF_LIFE", () => {
  it("allows exactly what can sell before expiry", () => {
    expect(check([[bread, 30]]).ok).toBe(true);
  });
  it("rejects more than can sell before expiry and suggests the most that can", () => {
    const result = check([[bread, 35]]);
    expect(rules(result)).toEqual(["SHELF_LIFE"]);
    expect(result.adjustedLines).toEqual([{ itemId: 2, qty: 30 }]);
  });
  it("ignores non-perishables, however slowly they sell", () => {
    expect(check([[{ ...rice, dailyForecast: flat(0) }, 50]]).ok).toBe(true);
  });
  it("extends the forecast for a shelf life longer than seven days", () => {
    const eggs = { ...bread, shelfLifeDays: 14, maxStock: 500 }; // 140 can sell
    expect(check([[eggs, 130]]).ok).toBe(true);
    expect(rules(check([[eggs, 135]]))).toEqual(["SHELF_LIFE"]);
  });
});

describe("MAX_STOCK", () => {
  it("allows filling the shelf exactly", () => {
    expect(check([[rice, 80]]).ok).toBe(true);
  });
  it("rejects overfilling and suggests what still fits", () => {
    const result = check([[rice, 90]]);
    expect(rules(result)).toEqual(["MAX_STOCK"]);
    expect(result.adjustedLines).toEqual([{ itemId: 1, qty: 80 }]);
  });
  it("counts stock that is already on its way", () => {
    expect(rules(check([[{ ...rice, incoming: 30 }, 60]]))).toEqual(["MAX_STOCK"]);
  });
  it("suggests no line at all when the shelf is full", () => {
    expect(check([[{ ...rice, onHand: 100 }, 10]]).adjustedLines).toEqual([]);
  });
});

describe("INACTIVE_ITEM", () => {
  const discontinued = { ...rice, active: false };
  it("rejects a discontinued item", () => {
    expect(rules(check([[discontinued, 10]]))).toEqual(["INACTIVE_ITEM"]);
  });
  it("never suggests a quantity for it", () => {
    expect(check([[discontinued, 10]]).adjustedLines).toEqual([]);
  });
  it("rejects the whole draft even if the other lines are fine", () => {
    const result = check([
      [discontinued, 10],
      [bread, 10],
    ]);
    expect(result.ok).toBe(false);
    expect(result.adjustedLines).toEqual([{ itemId: 2, qty: 10 }]);
  });
});

describe("SUPPLIER_MIN", () => {
  it("warns below the minimum without blocking the order", () => {
    const result = check([[rice, 10]], { supplierMinOrderValue: 501 });
    expect(rules(result)).toEqual(["SUPPLIER_MIN"]);
    expect(result.violations[0]?.severity).toBe("warning");
    expect(result.ok).toBe(true);
  });
  it("is silent at exactly the minimum", () => {
    expect(check([[rice, 10]], { supplierMinOrderValue: 500 }).violations).toEqual([]);
  });
  it("does not hide a real error", () => {
    expect(check([[rice, 11]], { supplierMinOrderValue: 5000 }).ok).toBe(false);
  });
});

describe("NON_POSITIVE", () => {
  it("rejects zero", () => {
    expect(rules(check([[rice, 0]]))).toEqual(["NON_POSITIVE"]);
  });
  it("rejects a negative quantity once, without noise from other rules", () => {
    expect(rules(check([[rice, -15]]))).toEqual(["NON_POSITIVE"]);
  });
  it("does not let a negative line pay for another one", () => {
    const lines: [ItemContext, number][] = [
      [rice, -10],
      [bread, 10],
    ];
    expect(rules(check(lines, { weeklyBudget: 299 }))).toEqual(["NON_POSITIVE", "BUDGET"]);
  });
});

describe("UNKNOWN_ITEM and WRONG_SUPPLIER", () => {
  it("rejects an item that does not exist", () => {
    expect(rules(check([[rice, 10]], { items: [] }))).toEqual(["UNKNOWN_ITEM"]);
  });
  it("rejects an item that another supplier sells", () => {
    const result = check([[{ ...rice, supplierId: 2 }, 10]]);
    expect(rules(result)).toEqual(["WRONG_SUPPLIER"]);
    expect(result.adjustedLines).toEqual([]);
  });
});

describe("combined rules", () => {
  it("reports every problem in one pass", () => {
    const result = check(
      [
        [rice, 95],
        [bread, 33],
      ],
      { weeklyBudget: 1000 },
    );
    expect(rules(result)).toEqual(["PACK_SIZE", "MAX_STOCK", "PACK_SIZE", "SHELF_LIFE", "BUDGET"]);
  });

  it("rounds down when rounding up to a pack would break another rule", () => {
    // 28 rounds up to 30, but only 25 more can sell in time
    const result = check([[{ ...bread, onHand: 15 }, 28]]);
    expect(result.adjustedLines).toEqual([{ itemId: 2, qty: 25 }]);
  });

  it("suggests lines that pass when checked again", () => {
    const first = check([
      [rice, 95],
      [bread, 33],
    ]);
    const second = checkDraft(
      { supplierId: 5, lines: first.adjustedLines },
      {
        weeklyBudget: 100_000,
        committedThisWeek: 0,
        supplierMinOrderValue: 0,
        items: [rice, bread],
      },
    );
    expect(first.ok).toBe(false);
    expect(second.ok).toBe(true);
  });
});

describe("draftSchema", () => {
  it("rejects the same item twice, because the lines could break a limit together", () => {
    const line = { itemId: 1, qty: 10 };
    expect(draftSchema.safeParse({ supplierId: 5, lines: [line, line] }).success).toBe(false);
  });
});
