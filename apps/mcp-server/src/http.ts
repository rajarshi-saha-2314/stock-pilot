// Streamable HTTP entry point, used by the agent and by remote Claude Desktop clients.
import { createHash, timingSafeEqual } from "node:crypto";
import { createForecastClient } from "@stockpilot/core";
import { startTracing } from "@stockpilot/core/langfuse";
import { createDb, env, loadEnv } from "@stockpilot/db";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type RequestHandler } from "express";
import { z } from "zod";
import { createServer } from "./server.js";
import type { ToolDeps } from "./tools/tool.js";
import { langfuseTracing } from "./tracing.js";

const sha256 = (text: string) => createHash("sha256").update(text).digest();

/** Compares in constant time, so response times reveal nothing about the token. */
function requireBearerToken(token: string): RequestHandler {
  // timingSafeEqual needs equal lengths, which hashing guarantees
  const expected = sha256(`Bearer ${token}`);
  return (req, res, next) => {
    if (timingSafeEqual(sha256(req.headers.authorization ?? ""), expected)) return next();
    res.status(401).set("WWW-Authenticate", "Bearer").json({ error: "Unauthorized" });
  };
}

export function createHttpApp(token: string, deps: Omit<ToolDeps, "runId">) {
  if (!token) throw new Error("MCP_TOKEN is not set");
  const app = express().disable("x-powered-by");

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Authentication comes before body parsing, so strangers cannot make the server do any work
  app.use("/mcp", requireBearerToken(token), express.json());

  app.post("/mcp", async (req, res) => {
    // Links tool calls and saved drafts to the agent run that made them
    const runId = z.uuid().optional().safeParse(req.get("x-run-id"));
    if (!runId.success) {
      res.status(400).json({ error: "x-run-id must be a UUID" });
      return;
    }
    // Stateless: a fresh server per request, so runs never share state and restarts are harmless
    const server = createServer({ ...deps, runId: runId.data });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Without sessions there is no stream to resume (GET) and nothing to end (DELETE)
  app.all("/mcp", (_req, res) => {
    res.status(405).set("Allow", "POST").json({ error: "Method not allowed" });
  });

  return app;
}

if (import.meta.main) {
  loadEnv();
  startTracing();
  const port = Number(env("MCP_PORT", "3001"));
  const app = createHttpApp(env("MCP_TOKEN", ""), {
    db: createDb().db,
    getForecast: createForecastClient(),
    trace: langfuseTracing,
  });
  app.listen(port, () => console.log(`StockPilot MCP server listening on port ${port}`));
}
