// Fake message streams in the shape of the Claude Agent SDK. No test may call the real API.
import { MCP_TOOL_NAMES } from "@stockpilot/core";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentConfig } from "../src/config.js";

export const config: AgentConfig = {
  apiKey: "test-key",
  model: "claude-haiku-5-5",
  mcpUrl: "http://mcp.test/mcp",
  mcpToken: "test-token",
  maxTurns: 25,
  timeoutMs: 5_000,
};

// Only the fields that the agent reads are filled in
const message = (fields: Record<string, unknown>) => fields as unknown as SDKMessage;

export const init = (
  tools: string[] = MCP_TOOL_NAMES.map((name) => `mcp__stockpilot__${name}`),
  status = "connected",
) =>
  message({
    type: "system",
    subtype: "init",
    tools,
    mcp_servers: [{ name: "stockpilot", status }],
  });

export const toolCalls = (...names: string[]) =>
  message({
    type: "assistant",
    message: {
      content: [
        { type: "text", text: "Checking." },
        ...names.map((name) => ({ type: "tool_use", name: `mcp__stockpilot__${name}` })),
      ],
    },
  });

const totals = {
  total_cost_usd: 0.0123,
  modelUsage: {
    "claude-haiku-5-5": {
      inputTokens: 100,
      cacheReadInputTokens: 800,
      cacheCreationInputTokens: 50,
      outputTokens: 200,
    },
  },
};

export const success = (result = "Drafted one order for milk.") =>
  message({ type: "result", subtype: "success", is_error: false, result, ...totals });

export const failure = (subtype = "error_max_turns") =>
  message({ type: "result", subtype, is_error: true, errors: ["Too many turns"], ...totals });

export async function* stream(...messages: SDKMessage[]): AsyncGenerator<SDKMessage> {
  yield* messages;
}

/** A stream that hangs forever after its first messages, even when it is aborted. */
export async function* hangingStream(...messages: SDKMessage[]): AsyncGenerator<SDKMessage> {
  yield* messages;
  await new Promise(() => {});
}
