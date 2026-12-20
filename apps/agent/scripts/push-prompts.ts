// Upload prompts/system.md to LangFuse as the new production version: npm run prompts:push
import { loadEnv } from "@stockpilot/db";
import { langfuseConfig } from "@stockpilot/core/langfuse";
import { LangfuseClient } from "@langfuse/client";
import { PROMPT_NAME, readLocalPrompt } from "../src/prompts.js";

loadEnv();
const config = langfuseConfig();
if (!config) throw new Error("Set LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY in .env first");

const langfuse = new LangfuseClient(config);
const created = await langfuse.prompt.create({
  name: PROMPT_NAME,
  type: "text",
  prompt: readLocalPrompt(),
  labels: ["production"], // the version that getSystemPrompt() asks for
});
await langfuse.shutdown();
console.log(`Uploaded ${PROMPT_NAME} version ${created.version}`);
