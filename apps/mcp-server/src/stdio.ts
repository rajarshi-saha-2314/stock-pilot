// Local entry point: Claude Desktop starts this file and talks to it over stdin and stdout.
// There is no token, because only a program on this computer can reach it.
// Never use console.log here: stdout belongs to the protocol.
import { createForecastClient } from "@stockpilot/core";
import { createDb, loadEnv } from "@stockpilot/db";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { noTracing } from "./tracing.js";

loadEnv();
const server = createServer({
  db: createDb().db,
  getForecast: createForecastClient(),
  trace: noTracing,
});
await server.connect(new StdioServerTransport());
console.error("StockPilot MCP server is ready on stdio");
