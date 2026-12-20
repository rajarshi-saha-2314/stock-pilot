import { agentRuns, purchaseOrders, type Db } from "@stockpilot/db";
import { seed } from "@stockpilot/db/seed";
import { createTestDb, postgresAvailable } from "@stockpilot/db/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readLocalPrompt } from "../src/prompts.js";
import { buildOptions, runAgent, type Query } from "../src/run-agent.js";
import { config, failure, hangingStream, init, stream, success, toolCalls } from "./fake-sdk.js";

describe("agent permissions", () => {
  afterEach(() => vi.unstubAllEnvs());
  const options = () => buildOptions(config, "prompt", "run-1", new AbortController());

  it("allows only StockPilot MCP tools, none of which can decide on an order", () => {
    const allowed = options().allowedTools ?? [];
    expect(allowed).toHaveLength(8);
    expect(allowed.every((tool) => /^mcp__stockpilot__[a-z_]+$/.test(tool))).toBe(true);
    expect(allowed.filter((tool) => /approve|reject|receive|edit/.test(tool))).toEqual([]);
  });

  it("disables every built-in tool and never asks for permission", () => {
    expect(options()).toMatchObject({
      tools: [],
      permissionMode: "dontAsk",
      settingSources: [],
      strictMcpConfig: true,
      skills: [],
    });
    expect(options()).not.toHaveProperty("allowDangerouslySkipPermissions");
  });

  it("connects to one MCP server, with the token and the run id", () => {
    expect(options().mcpServers).toEqual({
      stockpilot: {
        type: "http",
        url: "http://mcp.test/mcp",
        headers: { Authorization: "Bearer test-token", "x-run-id": "run-1" },
        alwaysLoad: true,
      },
    });
  });

  it("limits the number of turns", () => {
    expect(options().maxTurns).toBe(25);
  });

  it("does not hand other secrets to the agent process", () => {
    vi.stubEnv("DATABASE_URL", "postgres://secret");
    vi.stubEnv("LANGFUSE_SECRET_KEY", "secret");
    vi.stubEnv("POSTGRES_PASSWORD", "secret");
    const passedOn = options().env ?? {};
    expect(passedOn.ANTHROPIC_API_KEY).toBe("test-key");
    expect(Object.values(passedOn).filter((value) => value?.includes("secret"))).toEqual([]);
  });

  it("mentions every step the prompt must enforce", () => {
    const prompt = readLocalPrompt();
    for (const text of ["check_draft", "one draft per supplier", "budget", "perishables"]) {
      expect(prompt).toContain(text);
    }
  });
});

describe.skipIf(!(await postgresAvailable()))("runAgent", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  beforeAll(async () => {
    testDb = await createTestDb("run_agent");
    db = testDb.db;
    await seed(db, { mode: "fixture", startDate: "2017-10-01" });
  });
  afterAll(() => testDb?.drop());

  it("records a successful run with tool calls, tokens, cost and summary", async () => {
    const query = vi.fn<Query>(() =>
      stream(
        init(),
        toolCalls("get_stock_levels", "get_forecast"),
        toolCalls("list_orders"),
        success(),
      ),
    );
    const run = await runAgent(db, "nightly", config, query);

    expect(run).toMatchObject({
      simDate: "2017-09-30",
      trigger: "nightly",
      status: "succeeded",
      numToolCalls: 3,
      inputTokens: 950, // cached tokens count as input too
      outputTokens: 200,
      costUsd: 0.0123,
      summary: "Drafted one order for milk.",
      error: null,
    });
    expect(run.finishedAt).toBeInstanceOf(Date);
    const { prompt, options } = query.mock.calls[0]![0];
    expect(prompt).toContain("2017-09-30");
    expect(options?.mcpServers).toMatchObject({ stockpilot: { headers: { "x-run-id": run.id } } });
  });

  it("records a run that the SDK ended with an error, including what it cost", async () => {
    const run = await runAgent(db, "manual", config, () => stream(init(), failure()));
    expect(run).toMatchObject({ status: "failed", outputTokens: 200, costUsd: 0.0123 });
    expect(run.error).toBe("error_max_turns: Too many turns");
  });

  it("records a crash and keeps the drafts that were already saved", async () => {
    const run = await runAgent(db, "manual", config, async function* ({ options }) {
      yield init();
      yield toolCalls("draft_purchase_order");
      const { headers } = options!.mcpServers!.stockpilot as { headers: Record<string, string> };
      await db.insert(purchaseOrders).values({
        supplierId: 2,
        totalCost: 468,
        simDate: "2017-09-30",
        runId: headers["x-run-id"],
      });
      throw new Error("Connection lost");
    });
    expect(run).toMatchObject({ status: "failed", numToolCalls: 1, error: "Connection lost" });
    const orders = await db.select().from(purchaseOrders);
    expect(orders).toMatchObject([{ runId: run.id, status: "draft" }]);
  });

  it("records a timeout and aborts the agent", async () => {
    let signal: AbortSignal | undefined;
    const run = await runAgent(db, "manual", { ...config, timeoutMs: 50 }, ({ options }) => {
      signal = options?.abortController?.signal;
      return hangingStream(init(), toolCalls("get_sales"));
    });
    expect(run).toMatchObject({ status: "timeout", numToolCalls: 1 });
    expect(run.error).toContain("Stopped after");
    expect(signal?.aborted).toBe(true);
  });

  it("stops if any other tool is available", async () => {
    const run = await runAgent(db, "manual", config, () =>
      stream(init(["mcp__stockpilot__get_sales", "Bash"]), success()),
    );
    expect(run).toMatchObject({ status: "failed", error: "Unexpected tools: Bash" });
  });

  it("fails clearly when the MCP server is down", async () => {
    const run = await runAgent(db, "manual", config, () => stream(init([], "failed"), success()));
    expect(run.error).toContain("MCP server is not available");
  });

  it("fails without an API key and never starts the SDK", async () => {
    const query = vi.fn<Query>();
    const run = await runAgent(db, "manual", { ...config, apiKey: "" }, query);
    expect(run).toMatchObject({ status: "failed", error: "ANTHROPIC_API_KEY is not set" });
    expect(query).not.toHaveBeenCalled();
  });

  it("leaves no run marked as running", async () => {
    const runs = await db.select({ status: agentRuns.status }).from(agentRuns);
    expect(runs.length).toBeGreaterThan(5);
    expect(runs.filter((run) => run.status === "running")).toEqual([]);
  });
});
