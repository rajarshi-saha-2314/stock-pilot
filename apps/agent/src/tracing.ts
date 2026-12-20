import { flushTracing, TRACE_NAME, traceOfRun, tracingEnabled } from "@stockpilot/core/langfuse";
import { propagateAttributes, startObservation } from "@langfuse/tracing";
import type { Outcome } from "./run-agent.js";

interface RunInfo {
  runId: string;
  simDate: string;
  trigger: string;
  model: string;
  prompt: string;
}

/**
 * Record one agent run as a LangFuse trace. The MCP server adds its tool calls to the same trace.
 * Returns the trace id for the dashboard link, or null when tracing is off.
 */
export async function traceAgentRun(
  info: RunInfo,
  work: () => Promise<Outcome>,
): Promise<{ outcome: Outcome; traceId: string | null }> {
  if (!tracingEnabled()) return { outcome: await work(), traceId: null };

  const parentSpanContext = await traceOfRun(info.runId);
  const tags = [`sim-date:${info.simDate}`, `model:${info.model}`, info.trigger];
  const span = propagateAttributes({ traceName: TRACE_NAME, tags }, () =>
    startObservation(
      TRACE_NAME,
      { input: info.prompt, model: info.model, metadata: { runId: info.runId } },
      // A generation, because only generations carry tokens and cost in LangFuse
      { asType: "generation", parentSpanContext },
    ),
  );

  const outcome = await work(); // never throws: failures are part of the outcome
  span.update({
    output: outcome.summary ?? outcome.error,
    usageDetails: { input: outcome.inputTokens, output: outcome.outputTokens },
    costDetails: { total: outcome.costUsd },
    level: outcome.status === "succeeded" ? "DEFAULT" : "ERROR",
    statusMessage: outcome.error ?? outcome.status,
  });
  span.end();
  await flushTracing();
  return { outcome, traceId: parentSpanContext.traceId };
}
