import { createDb } from "@stockpilot/db";

// Next.js reloads modules during development. Keeping the pool on globalThis avoids opening a new
// set of connections on every reload.
const shared = globalThis as typeof globalThis & { stockpilot?: ReturnType<typeof createDb> };

export const db = (shared.stockpilot ??= createDb()).db;
