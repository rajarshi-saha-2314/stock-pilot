// Command behind `npm run db:setup`: migrate, then seed only if the database is empty.
import { createDb } from "./client.js";
import { env, loadEnv } from "./env.js";
import { runMigrations } from "./migrate.js";
import { seed, type SeedMode } from "./seed.js";

loadEnv();
const mode = env("SEED_MODE", "kaggle");
if (mode !== "kaggle" && mode !== "fixture") throw new Error(`Unknown SEED_MODE: ${mode}`);

const { db, close } = createDb();
try {
  await runMigrations(db);
  const seeded = await seed(db, { mode: mode satisfies SeedMode });
  console.log(seeded ? `Seeded the database (${mode} sales)` : "Already seeded, nothing to do");
} finally {
  await close();
}
