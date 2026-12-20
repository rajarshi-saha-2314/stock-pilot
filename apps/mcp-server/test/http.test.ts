import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Db } from "@stockpilot/db";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpApp } from "../src/http.js";
import { noTracing } from "../src/tracing.js";

const TOKEN = "test-token";
// These tests never reach a tool, so neither the database nor the forecast service is needed
const deps = {
  db: {} as Db,
  getForecast: () => Promise.reject(new Error("not used")),
  trace: noTracing,
};

describe("HTTP transport", () => {
  let server: Server;
  let url: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = createHttpApp(TOKEN, deps).listen(0, "127.0.0.1", () => resolve());
    });
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const post = (headers: Record<string, string>) =>
    fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });

  it.each([
    ["no token", {}],
    ["a wrong token", { authorization: "Bearer wrong" }],
    ["the token without Bearer", { authorization: TOKEN }],
    ["an empty token", { authorization: "Bearer " }],
  ])("answers 401 for %s", async (_name, headers) => {
    const response = await post(headers as Record<string, string>);
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("get_stock_levels");
  });

  it("protects every method on /mcp", async () => {
    expect((await fetch(`${url}/mcp`)).status).toBe(401);
    expect((await fetch(`${url}/mcp`, { method: "DELETE" })).status).toBe(401);
  });

  it("serves a real MCP client that has the token", async () => {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
      }),
    );
    expect((await client.listTools()).tools).toHaveLength(8);
    await client.close();
  });

  it("rejects a malformed run id", async () => {
    const authorization = `Bearer ${TOKEN}`;
    expect((await post({ authorization, "x-run-id": "'; drop table" })).status).toBe(400);
    expect((await post({ authorization, "x-run-id": crypto.randomUUID() })).status).toBe(200);
  });

  it("answers health checks without a token", async () => {
    expect((await fetch(`${url}/health`)).status).toBe(200);
  });

  it("refuses to start without a token", () => {
    expect(() => createHttpApp("", deps)).toThrow("MCP_TOKEN");
  });
});
