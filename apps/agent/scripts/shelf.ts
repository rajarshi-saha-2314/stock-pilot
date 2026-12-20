import { addDays } from "@stockpilot/db";

interface Batch {
  qty: number;
  /** Last day this batch may be sold. Null for goods that keep. */
  lastDay: string | null;
}

/**
 * Tracks how old the stock is. The app only stores a total per item, so the evaluation keeps the
 * deliveries apart itself and assumes the oldest units are sold first (FIFO).
 */
export class Shelf {
  private readonly batches = new Map<number, Batch[]>();

  /** Goods on sale from `firstDay`. With a shelf life of 2 days: that day and the next. */
  add(itemId: number, qty: number, firstDay: string, shelfLifeDays: number | null): void {
    const lastDay = shelfLifeDays === null ? null : addDays(firstDay, shelfLifeDays - 1);
    this.batches.set(itemId, [...(this.batches.get(itemId) ?? []), { qty, lastDay }]);
  }

  sell(itemId: number, qty: number): void {
    for (const batch of this.batches.get(itemId) ?? []) {
      const taken = Math.min(batch.qty, qty);
      batch.qty -= taken;
      qty -= taken;
    }
  }

  /** Throw away whatever can no longer be sold after `day`. Returns the wasted units per item. */
  expire(day: string): Map<number, number> {
    const isExpired = (batch: Batch) => batch.lastDay !== null && batch.lastDay <= day;
    const wasted = new Map<number, number>();
    for (const [itemId, batches] of this.batches) {
      const qty = batches.filter(isExpired).reduce((sum, batch) => sum + batch.qty, 0);
      if (qty > 0) wasted.set(itemId, qty);
      this.batches.set(
        itemId,
        batches.filter((batch) => batch.qty > 0 && !isExpired(batch)),
      );
    }
    return wasted;
  }
}
