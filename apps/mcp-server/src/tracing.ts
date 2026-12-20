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
