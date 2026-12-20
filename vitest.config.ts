import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{packages,apps}/*/test/**/*.test.ts"],
    // The first TypeScript tests arrive with the database package (Phase 2)
    passWithNoTests: true,
  },
});
