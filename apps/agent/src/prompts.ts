import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { langfuseConfig } from "@stockpilot/core/langfuse";
import { LangfuseClient } from "@langfuse/client";

export const PROMPT_NAME = "stockpilot-system";

// Both src/ and dist/ sit one level below the app folder
const LOCAL_PROMPT = resolve(import.meta.dirname, "../prompts/system.md");

export const readLocalPrompt = () => readFileSync(LOCAL_PROMPT, "utf8");

let client: LangfuseClient | undefined;

/**
 * The system prompt from LangFuse, so it can be changed without a deployment.
 * Falls back to the file in this repo when LangFuse is not configured or cannot be reached.
 */
export async function getSystemPrompt(): Promise<string> {
  const local = readLocalPrompt();
  const config = langfuseConfig();
  if (!config) return local;

  client ??= new LangfuseClient(config); // kept, because the prompt cache lives inside it
  const prompt = await client.prompt.get(PROMPT_NAME, {
    type: "text",
    fallback: local,
    cacheTtlSeconds: 300,
    fetchTimeoutMs: 3000,
    maxRetries: 1,
  });
  if (prompt.isFallback) console.warn("LangFuse prompt not available, using the local file");
  return prompt.prompt;
}
