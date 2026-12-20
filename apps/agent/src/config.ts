import { env } from "@stockpilot/db";

export interface AgentConfig {
  apiKey: string;
  model: string;
  mcpUrl: string;
  mcpToken: string;
  maxTurns: number;
  timeoutMs: number;
}

export function loadAgentConfig(): AgentConfig {
  return {
    apiKey: env("ANTHROPIC_API_KEY", ""),
    model: env("AGENT_MODEL", "claude-haiku-5-5"),
    mcpUrl: env("MCP_URL", "http://127.0.0.1:3001/mcp"),
    mcpToken: env("MCP_TOKEN", ""),
    maxTurns: Number(env("AGENT_MAX_TURNS", "25")),
    timeoutMs: Number(env("AGENT_TIMEOUT_MS", "180000")),
  };
}
