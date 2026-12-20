import { defineConfig } from "drizzle-kit";

// Only used by `npm run db:generate`, which compares the schema with the last migration
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
});
