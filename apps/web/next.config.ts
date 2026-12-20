import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

const root = resolve(import.meta.dirname, "../..");

// Local development shares the .env at the repo root. Containers get real environment variables.
const envFile = resolve(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config: NextConfig = {
  output: "standalone",
  // The workspace packages live outside this folder, so file tracing starts at the repo root
  outputFileTracingRoot: root,
  transpilePackages: ["@stockpilot/core", "@stockpilot/db"],
  poweredByHeader: false,
};

export default config;
