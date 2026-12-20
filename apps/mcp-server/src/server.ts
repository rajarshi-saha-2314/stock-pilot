import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerCheckDraft } from "./tools/check-draft.js";
import { registerDraftPurchaseOrder } from "./tools/draft-purchase-order.js";
import { registerGetForecast } from "./tools/get-forecast.js";
import { registerGetItemDetails } from "./tools/get-item-details.js";
import { registerGetSales } from "./tools/get-sales.js";
import { registerGetStockLevels } from "./tools/get-stock-levels.js";
import { registerGetStoreSummary } from "./tools/get-store-summary.js";
import { registerListOrders } from "./tools/list-orders.js";
import type { ToolDeps } from "./tools/tool.js";

/**
 * All tools an AI can use on the shop.
 *
 * There is deliberately NO tool to approve, reject, edit or receive an order. Spending money is a
 * human decision, made in the dashboard. Because the tool does not exist, no prompt, mistake or
 * injected instruction can make the agent place an order. Do not add one here.
 */
export function createServer(deps: ToolDeps): McpServer {
  const server = new McpServer({ name: "stockpilot", version: "0.1.0" });
  registerGetStoreSummary(server, deps);
  registerGetStockLevels(server, deps);
  registerGetSales(server, deps);
  registerGetForecast(server, deps);
  registerGetItemDetails(server, deps);
  registerCheckDraft(server, deps);
  registerDraftPurchaseOrder(server, deps);
  registerListOrders(server, deps);
  return server;
}
