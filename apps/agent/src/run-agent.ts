// One run of the restocking agent, from start to finish.
import { getSimDate, MCP_TOOL_NAMES } from "@stockpilot/core";
import { agentRuns, type Db } from "@stockpilot/db";
import { query, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { eq } from "drizzle-orm";
import { loadAgentConfig, type AgentConfig } from "./config.js";
import { getSystemPrompt } from "./prompts.js";
import { traceAgentRun } from "./tracing.js";

export type AgentRun = typeof agentRuns.$inferSelect;
export type Trigger = AgentRun["trigger"];

/** The part of the SDK we use. Tests replace it with a fake stream, so they never cost money. */
export type Query = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

const MCP_SERVER = "stockpilot";
const TOOL_PREFIX = `mcp__${MCP_SERVER}__`;

// The only variables the agent process gets. The SDK would otherwise pass on everything, including
// the database password and the LangFuse keys.
const PASSED_ON = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "ANTHROPIC_BASE_URL",
];

export function buildOptions(
  config: AgentConfig,
  systemPrompt: string,
  runId: string,
  abortController: AbortController,
): Options {
  return {
    model: config.model,
    systemPrompt,
    maxTurns: config.maxTurns,
    abortController,
    mcpServers: {
      [MCP_SERVER]: {
        type: "http",
        url: config.mcpUrl,
        headers: { Authorization: `Bearer ${config.mcpToken}`, "x-run-id": runId },
        alwaysLoad: true, // have the tools ready on the first turn
      },
    },

    // --- What the agent may do ---
    tools: [], // no built-in tools: no shell, no files, no web
    allowedTools: MCP_TOOL_NAMES.map((name) => TOOL_PREFIX + name),
    permissionMode: "dontAsk", // deny anything else, and never wait for a human to answer
    settingSources: [], // ignore settings, hooks and CLAUDE.md files on this machine
    strictMcpConfig: true, // ignore any other MCP server configured on this machine
    skills: [],
    persistSession: false,

    env: {
      ...Object.fromEntries(
        PASSED_ON.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])),
      ),
      ANTHROPIC_API_KEY: config.apiKey,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    },
  };
}

export type Outcome = Pick<
  AgentRun,
  "status" | "numToolCalls" | "inputTokens" | "outputTokens" | "costUsd" | "summary" | "error"
>;

/** Read the stream to the end, updating `outcome` along the way so that a crash keeps the facts. */
async function follow(messages: AsyncIterable<SDKMessage>, outcome: Outcome): Promise<void> {
  for await (const message of messages) {
    if (message.type === "system" && message.subtype === "init") {
      // Trust, but verify: stop at once if an SDK update ever lets another tool through
      const unexpected = message.tools.filter((tool) => !tool.startsWith(TOOL_PREFIX));
      if (unexpected.length > 0) throw new Error(`Unexpected tools: ${unexpected.join(", ")}`);
      const server = message.mcp_servers.find(({ name }) => name === MCP_SERVER);
      if (server?.status !== "connected") {
        throw new Error(`The MCP server is not available (${server?.status ?? "missing"})`);
      }
    }
    if (message.type === "assistant") {
      const blocks = message.message.content;
      outcome.numToolCalls += blocks.filter((block) => block.type === "tool_use").length;
    }
    if (message.type === "result") {
      const usage = Object.values(message.modelUsage);
      const total = (count: (model: (typeof usage)[number]) => number) =>
        usage.reduce((sum, model) => sum + count(model), 0);
      outcome.inputTokens = total(
        (m) => m.inputTokens + m.cacheReadInputTokens + m.cacheCreationInputTokens,
      );
      outcome.outputTokens = total((m) => m.outputTokens);
      outcome.costUsd = message.total_cost_usd;

      if (message.subtype === "success" && !message.is_error) {
        outcome.status = "succeeded";
        outcome.summary = message.result;
      } else {
        const details = message.subtype === "success" ? [message.result] : message.errors;
        throw new Error([message.subtype, ...details].join(": "));
      }
    }
  }
  if (outcome.status !== "succeeded") throw new Error("The agent stopped without a result");
}

/** Run the agent and describe how it went. Never throws: a failure is an outcome too. */
async function execute(
  runId: string,
  prompt: string,
  config: AgentConfig,
  startQuery: Query,
): Promise<Outcome> {
  const outcome: Outcome = {
    status: "failed",
    numToolCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    summary: null,
    error: null,
  };
  const abortController = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let timedOut = false;

  try {
    // Without a key, the SDK could silently use a personal Claude login found on this machine
    if (!config.apiKey) throw new Error("ANTHROPIC_API_KEY is not set");

    const options = buildOptions(config, await getSystemPrompt(), runId, abortController);
    const messages = startQuery({ prompt, options });
    // Racing a timer, and not only aborting, also covers a stream that ignores the abort
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`Stopped after ${config.timeoutMs / 1000} seconds`));
        abortController.abort();
      }, config.timeoutMs);
    });
    await Promise.race([follow(messages, outcome), timeout]);
  } catch (error) {
    outcome.status = timedOut ? "timeout" : "failed";
    outcome.error = error instanceof Error ? error.message : String(error);
  } finally {
    clearTimeout(timer);
    abortController.abort(); // also ends the agent process after a failure halfway
  }
  return outcome;
}

/**
 * Run the agent for the current simulated date and record what happened.
 * A failed run is stored, not thrown, and drafts that were already saved stay as drafts.
 */
export async function runAgent(
  db: Db,
  trigger: Trigger,
  config: AgentConfig = loadAgentConfig(),
  startQuery: Query = query,
): Promise<AgentRun> {
  const simDate = await getSimDate(db);
  const [run] = await db.insert(agentRuns).values({ simDate, trigger }).returning();
  const runId = run!.id;
  const prompt =
    `The shop has closed for ${simDate}. Review the stock and draft the purchase orders ` +
    "that are needed.";

  const { outcome, traceId } = await traceAgentRun(
    { runId, simDate, trigger, model: config.model, prompt },
    () => execute(runId, prompt, config, startQuery),
  );

  const [finished] = await db
    .update(agentRuns)
    .set({ ...outcome, langfuseTraceId: traceId, finishedAt: new Date() })
    .where(eq(agentRuns.id, runId))
    .returning();
  return finished!;
}
