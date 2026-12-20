import { flushTracing, startTracing, stopTracing, traceOfRun } from "@stockpilot/core/langfuse";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getSystemPrompt, readLocalPrompt } from "../src/prompts.js";
import type { Outcome } from "../src/run-agent.js";
import { traceAgentRun } from "../src/tracing.js";

const RUN_ID = "3f0c8f6e-0d5c-4a52-9a53-2f3f4f1f6a10";
const info = {
  runId: RUN_ID,
  simDate: "2017-10-01",
  trigger: "nightly",
  model: "claude-haiku-5-5",
  prompt: "Review the stock",
};
const outcome: Outcome = {
  status: "succeeded",
  numToolCalls: 3,
  inputTokens: 950,
  outputTokens: 200,
  costUsd: 0.0123,
  summary: "Drafted one order.",
  error: null,
};

afterEach(async () => {
  await stopTracing();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("without LangFuse keys", () => {
  it("does nothing, and everything still works", async () => {
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "");
    vi.stubEnv("LANGFUSE_SECRET_KEY", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    startTracing();
    expect(await traceAgentRun(info, async () => outcome)).toEqual({ outcome, traceId: null });
    expect(await getSystemPrompt()).toBe(readLocalPrompt());
    await flushTracing();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("with LangFuse keys", () => {
  it("records one trace per run with tags, summary, tokens and cost", async () => {
    const exporter = new InMemorySpanExporter();
    startTracing({ publicKey: "pk", secretKey: "sk", baseUrl: "http://langfuse.test" }, exporter);
    const { traceId } = await traceAgentRun(info, async () => outcome);

    // The MCP server derives the same id from the run id
    expect(traceId).toBe((await traceOfRun(RUN_ID)).traceId);
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]!.name).toBe("stockpilot-nightly-run");
    expect(spans[0]!.spanContext().traceId).toBe(traceId);
    const attributes = JSON.stringify(spans[0]!.attributes);
    for (const text of [
      "sim-date:2017-10-01",
      "model:claude-haiku-5-5",
      "Drafted one order.",
      "950",
      "0.0123",
    ]) {
      expect(attributes).toContain(text);
    }
  });

  it("falls back to the local prompt when LangFuse cannot be reached", async () => {
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "pk");
    vi.stubEnv("LANGFUSE_SECRET_KEY", "sk");
    vi.stubEnv("LANGFUSE_HOST", "http://127.0.0.1:9"); // nothing listens on this port
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await getSystemPrompt()).toBe(readLocalPrompt());
  });
});
