import { TRACE_NAME, traceOfRun, tracingEnabled } from "@stockpilot/core/langfuse";
import { propagateAttributes, startObservation } from "@langfuse/tracing";

/** One tool call, as seen by the tracer. */
export interface ToolCall {
  name: string;
  input: unknown;
  /** The agent run that made the call, if any. Chats from Claude Desktop have none. */
  runId: string | undefined;
}

/** Wraps a tool call to record its duration and outcome. */
export type TraceToolCall = <T>(call: ToolCall, run: () => Promise<T>) => Promise<T>;

/** Used in tests and whenever tracing is not configured. */
export const noTracing: TraceToolCall = (_call, run) => run();

/** True for a draft that the shop's rules refused: check_draft says ok, the other one saved. */
function isViolation(result: unknown): boolean {
  const { ok, saved } = result as { ok?: boolean; saved?: boolean };
  return ok === false || saved === false;
}

/** Records every tool call as a LangFuse span, on the trace of the agent run that made it. */
export const langfuseTracing: TraceToolCall = async (call, run) => {
  if (!tracingEnabled()) return run();

  const parentSpanContext = call.runId ? await traceOfRun(call.runId) : undefined;
  const span = propagateAttributes({ traceName: call.runId ? TRACE_NAME : "stockpilot-chat" }, () =>
    startObservation(call.name, { input: call.input }, { asType: "tool", parentSpanContext }),
  );
  try {
    const result = await run();
    const violation = isViolation(result);
    span.update({
      output: result,
      level: violation ? "WARNING" : "DEFAULT",
      statusMessage: violation ? "violation" : "ok",
    });
    return result;
  } catch (error) {
    span.update({ level: "ERROR", statusMessage: String(error) });
    throw error;
  } finally {
    span.end();
  }
};
