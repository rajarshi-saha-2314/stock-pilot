import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Both src/ and dist/ sit one level below the app folder
const LOCAL_PROMPT = resolve(import.meta.dirname, "../prompts/system.md");

export const readLocalPrompt = () => readFileSync(LOCAL_PROMPT, "utf8");

export async function getSystemPrompt(): Promise<string> {
  return readLocalPrompt();
}
