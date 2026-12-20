// LangFuse setup shared by the agent and the MCP server. Imported as "@stockpilot/core/langfuse",
// so the dashboard never loads it. Without keys everything here does nothing.
import { env } from "@stockpilot/db";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { createTraceId, setLangfuseTracerProvider } from "@langfuse/tracing";
import type { SpanExporter } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

export const TRACE_NAME = "stockpilot-nightly-run";

export interface LangfuseConfig {
  publicKey: string;
  secretKey: string;
  baseUrl: string;
}

/** Null when no keys are set, which turns tracing and prompt management off. */
export function langfuseConfig(): LangfuseConfig | null {
  const publicKey = env("LANGFUSE_PUBLIC_KEY", "");
  const secretKey = env("LANGFUSE_SECRET_KEY", "");
  if (!publicKey || !secretKey) return null;
  return { publicKey, secretKey, baseUrl: env("LANGFUSE_HOST", "https://cloud.langfuse.com") };
}

let provider: NodeTracerProvider | null = null;

export const tracingEnabled = () => provider !== null;

/** Call once at startup. Tests pass an in-memory exporter, so nothing leaves the machine. */
export function startTracing(config = langfuseConfig(), exporter?: SpanExporter): void {
  if (!config || provider) return;
  provider = new NodeTracerProvider({
    spanProcessors: [new LangfuseSpanProcessor({ ...config, exporter })],
  });
  provider.register();
  setLangfuseTracerProvider(provider);
}

/** Send what is buffered. Tracing problems are logged and never break the work being traced. */
export async function flushTracing(): Promise<void> {
  await provider?.forceFlush().catch((error) => console.error("LangFuse flush failed:", error));
}

export async function stopTracing(): Promise<void> {
  await provider?.shutdown().catch((error) => console.error("LangFuse shutdown failed:", error));
  provider = null;
  setLangfuseTracerProvider(null);
}

/**
 * The trace of an agent run. The id is derived from the run id, so the agent and the MCP server
 * write to the same trace although they are separate processes.
 */
export async function traceOfRun(runId: string) {
  return {
    traceId: await createTraceId(runId),
    spanId: "0123456789abcdef", // OpenTelemetry wants a parent; LangFuse only uses the trace id
    traceFlags: 1, // sampled
  };
}
