import { flushTracing, startTracing, stopTracing, traceOfRun } from "@stockpilot/core/langfuse";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { langfuseTracing } from "../src/tracing.js";

const RUN_ID = "3f0c8f6e-0d5c-4a52-9a53-2f3f4f1f6a10";
const call = (runId?: string) => ({ name: "check_draft", input: { supplier_id: 2 }, runId });

describe("without LangFuse keys", () => {
  it("runs the tool and records nothing", async () => {
    startTracing(null);
    expect(await langfuseTracing(call(RUN_ID), async () => "result")).toBe("result");
  });
});

describe("with LangFuse keys", () => {
  const exporter = new InMemorySpanExporter();
  beforeAll(() =>
    startTracing({ publicKey: "pk", secretKey: "sk", baseUrl: "http://langfuse.test" }, exporter),
  );
  afterEach(() => exporter.reset());
  afterAll(() => stopTracing());

  async function trace(runId: string | undefined, run: () => Promise<unknown>) {
    const outcome = await langfuseTracing(call(runId), run).catch((error: Error) => error);
    await flushTracing();
    const [span] = exporter.getFinishedSpans();
    return { outcome, span: span!, attributes: JSON.stringify(span!.attributes) };
  }

  it("puts the span on the trace of the agent run", async () => {
    const { span, attributes } = await trace(RUN_ID, async () => ({ ok: true }));
    expect(span.name).toBe("check_draft");
    expect(span.spanContext().traceId).toBe((await traceOfRun(RUN_ID)).traceId);
    expect(attributes).toContain("supplier_id");
    expect(attributes).toContain("stockpilot-nightly-run");
  });

  it("marks a refused draft as a violation", async () => {
    const { attributes } = await trace(RUN_ID, async () => ({ saved: false }));
    expect(attributes).toContain("WARNING");
    expect(attributes).toContain("violation");
  });

  it("records an error and still passes it on", async () => {
    const { outcome, attributes } = await trace(RUN_ID, () => Promise.reject(new Error("Broken")));
    expect(outcome).toMatchObject({ message: "Broken" });
    expect(attributes).toContain("ERROR");
  });

  it("starts a separate trace for a call from a chat", async () => {
    const { span, attributes } = await trace(undefined, async () => ({}));
    expect(span.spanContext().traceId).not.toBe((await traceOfRun(RUN_ID)).traceId);
    expect(attributes).toContain("stockpilot-chat");
  });
});
