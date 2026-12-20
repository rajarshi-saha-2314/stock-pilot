// What the jobs do. Nothing here knows about BullMQ, so every rule can be tested directly.
import { advanceSimDate, getSimDate } from "@stockpilot/core";
import { agentRuns, salesDaily, salesSource, stockLevels, type Db } from "@stockpilot/db";
import { and, eq } from "drizzle-orm";
import { runAgent, type AgentRun, type Trigger } from "./run-agent.js";

/** Runs the agent for the current simulated date. Tests pass in a fake one. */
export type AgentRunner = (db: Db, trigger: Trigger) => Promise<Pick<AgentRun, "status">>;

/**
 * Live through one simulated day: replay its real demand, sell what is in stock, and move the
 * clock. Returns false, changing nothing, unless the clock stands on the day before.
 */
export async function advanceDay(db: Db, targetDate: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    // The clock moves first: its row lock keeps a second caller out until this day is complete
    if (!(await advanceSimDate(tx, targetDate))) return false;

    const demand = await tx.select().from(salesSource).where(eq(salesSource.date, targetDate));
    if (demand.length === 0) {
      // Throwing rolls the clock back
      throw new Error(`No sales to replay for ${targetDate}: the dataset has ended`);
    }
    // Locked, so a delivery that the owner receives at this moment is not overwritten
    const stock = new Map(
      (await tx.select().from(stockLevels).for("update")).map((row) => [row.itemId, row.onHand]),
    );

    for (const { itemId, qtyDemanded } of demand) {
      const onHand = stock.get(itemId) ?? 0;
      const qtySold = Math.min(qtyDemanded, onHand);
      await tx
        .insert(salesDaily)
        .values({ date: targetDate, itemId, qtyDemanded, qtySold, lostQty: qtyDemanded - qtySold });
      await tx
        .update(stockLevels)
        .set({ onHand: onHand - qtySold, updatedAt: new Date() })
        .where(eq(stockLevels.itemId, itemId));
    }
    return true;
  });
}

async function hasSucceededNightly(db: Db, simDate: string): Promise<boolean> {
  const [run] = await db
    .select({ id: agentRuns.id })
    .from(agentRuns)
    .where(
      and(
        eq(agentRuns.simDate, simDate),
        eq(agentRuns.trigger, "nightly"),
        eq(agentRuns.status, "succeeded"),
      ),
    );
  return run !== undefined;
}

export type NightlyResult = "agent ran" | "skipped";

/**
 * One full night: advance to targetDate, then run the agent.
 * Safe to repeat. If an earlier attempt crashed after advancing, only the agent part runs again.
 */
export async function runNightly(
  db: Db,
  targetDate: string,
  agent: AgentRunner = runAgent,
): Promise<NightlyResult> {
  const advanced = await advanceDay(db, targetDate);
  if (!advanced) {
    const simDate = await getSimDate(db);
    if (simDate < targetDate) throw new Error(`Cannot skip from ${simDate} to ${targetDate}`);
    if (simDate > targetDate) return "skipped"; // that night is long over
    if (await hasSucceededNightly(db, targetDate)) return "skipped";
  }
  await agent(db, "nightly");
  return "agent ran";
}

/** Only one worker exists, so a run still marked as running when it starts was cut off. */
export async function failInterruptedRuns(db: Db): Promise<number> {
  const rows = await db
    .update(agentRuns)
    .set({ status: "failed", error: "The worker stopped during this run", finishedAt: new Date() })
    .where(eq(agentRuns.status, "running"))
    .returning({ id: agentRuns.id });
  return rows.length;
}
