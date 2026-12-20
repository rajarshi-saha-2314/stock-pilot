import type { GetForecast } from "@stockpilot/core";
import type { Db } from "@stockpilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { TraceToolCall } from "../tracing.js";

/** What every tool can use. Passed in, so tests can swap the database and the forecast service. */
export interface ToolDeps {
  db: Db;
  getForecast: GetForecast;
  trace: TraceToolCall;
  runId?: string;
}

interface ToolDefinition<Input extends z.ZodRawShape, Output extends z.ZodRawShape> {
  name: string;
  description: string;
  input: Input;
  output: Output;
  readOnly: boolean;
  run: (args: z.output<z.ZodObject<Input>>, deps: ToolDeps) => Promise<unknown>;
}

/** Register a tool with validation, tracing and output formatting handled in one place. */
export function addTool<Input extends z.ZodRawShape, Output extends z.ZodRawShape>(
  server: McpServer,
  deps: ToolDeps,
  tool: ToolDefinition<Input, Output>,
): void {
  const input = z.object(tool.input);
  const output = z.object(tool.output);

  server.registerTool(
    tool.name,
    {
      description: tool.description,
      inputSchema: input,
      outputSchema: output,
      annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, openWorldHint: false },
    },
    // The SDK validates the arguments first, and turns a thrown error into a tool error
    async (args: unknown): Promise<CallToolResult> => {
      const parsedArgs = input.parse(args);
      const result = await deps.trace(
        { name: tool.name, input: parsedArgs, runId: deps.runId },
        // Parsing drops any field the output schema does not list, so nothing can leak by accident
        async () => output.parse(await tool.run(parsedArgs, deps)) as Record<string, unknown>,
      );
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );
}
