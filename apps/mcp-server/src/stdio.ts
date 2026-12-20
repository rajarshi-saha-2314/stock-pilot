// Local entry point: Claude Desktop starts this file and talks to it over stdin and stdout.
// There is no token, because only a program on this computer can reach it.
// Never use console.log here: stdout belongs to the protocol.
import { createForecastClient } from "@stockpilot/core";
import { startTracing } from "@stockpilot/core/langfuse";
import { createDb, loadEnv } from "@stockpilot/db";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { langfuseTracing } from "./tracing.js";

loadEnv();
startTracing();
const server = createServer({
  db: createDb().db,
  getForecast: createForecastClient(),
  trace: langfuseTracing,
});
await server.connect(new StdioServerTransport());
console.error("StockPilot MCP server is ready on stdio");
