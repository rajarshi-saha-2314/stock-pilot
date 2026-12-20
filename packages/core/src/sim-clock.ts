import { addDays, settings, type Db } from "@stockpilot/db";
import { eq } from "drizzle-orm";

/** The last simulated day whose sales are complete. */
export async function getSimDate(db: Db): Promise<string> {
  const [row] = await db.select({ simDate: settings.simDate }).from(settings);
  if (!row) throw new Error("The database is not seeded: run `npm run seed`");
  return row.simDate;
}

/**
 * Move the clock to targetDate, but only from the day before it.
 * One conditional UPDATE, so two callers racing for the same day cannot both succeed.
 * Returns false if the clock was anywhere else.
 */
export async function advanceSimDate(db: Db, targetDate: string): Promise<boolean> {
  const moved = await db
    .update(settings)
    .set({ simDate: targetDate })
    .where(eq(settings.simDate, addDays(targetDate, -1)))
    .returning({ simDate: settings.simDate });
  return moved.length === 1;
}
