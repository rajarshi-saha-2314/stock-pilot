# Chat with the shop from Claude Desktop

The agent's tools are an MCP server, so Claude Desktop can use them too. Claude can then answer questions about stock, sales and orders, and prepare drafts. It cannot approve, change or receive an order: no such tool exists.

In Claude Desktop, open **Settings → Developer → Edit Config**. This opens `claude_desktop_config.json`. Add one of the two entries below, save the file, and quit and restart Claude Desktop.

## Option 1: your local copy

Claude Desktop starts the server itself and talks to it over standard input and output. No token is needed.

1. Start the stack in the repository: `docker compose up -d --build --wait`
2. Build the server once: `npm ci`, then `npm run build:packages`, then `npm run build -w @stockpilot/mcp-server`
3. Add this entry with the full path to your copy:

```json
{
  "mcpServers": {
    "stockpilot": {
      "command": "node",
      "args": ["C:/path/to/stock-pilot/apps/mcp-server/dist/stdio.js"]
    }
  }
}
```

Forward slashes work on Windows too. On macOS and Linux the path looks like `/Users/you/stock-pilot/apps/mcp-server/dist/stdio.js`.

## Option 2: the deployed shop

Claude Desktop reads only local servers from this file. [`mcp-remote`](https://github.com/geelen/mcp-remote) is a small bridge to a remote one, and it can send the token.

```json
{
  "mcpServers": {
    "stockpilot": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<your-name>.duckdns.org/mcp",
        "--transport",
        "http-only",
        "--no-oauth",
        "--header",
        "Authorization:${AUTH_HEADER}"
      ],
      "env": {
        "AUTH_HEADER": "Bearer <MCP_TOKEN from the server's .env>"
      }
    }
  }
}
```

- There is no space after `Authorization:` on purpose. Claude Desktop on Windows breaks arguments that contain spaces, so the space sits inside the variable.
- `--no-oauth` stops the bridge from opening a browser window for a login that this server does not have.
- The token gives access to the shop's data. Anyone who can read this file can use it.

These flags were checked with `mcp-remote` 0.19.0.

## Questions to try

1. What is running low, and what should I do about it?
2. How did Maggi sell over the last two weeks compared with the forecast for the next seven days?
3. How much of this week's budget is left, and which drafts are using it?
4. Why did you order this quantity of bread? Explain it with the shelf life and the forecast.
5. Draft an order for the dairy supplier that stays under ₹2,000.

A draft from a chat appears on the dashboard's **Drafts** page, next to those of the nightly agent. You still have to approve it there.

## If it does not work

- **The server does not appear:** check the JSON for a missing comma, then quit Claude Desktop completely and start it again.
- **The server shows an error:** the logs are in `%APPDATA%\Claude\logs` on Windows and `~/Library/Logs/Claude` on macOS.
- **"Forecast service" errors:** the stack from step 1 is not running.
- **401 from the deployed shop:** the token does not match `MCP_TOKEN` on the server.

## Test the server without Claude

The official [MCP Inspector](https://github.com/modelcontextprotocol/inspector) talks to the server the same way Claude Desktop does, and costs nothing. Run it in the repository after step 2 above:

```bash
npx @modelcontextprotocol/inspector node apps/mcp-server/dist/stdio.js
```

It opens a page where you can list the tools and call them by hand. The command-line mode is quicker for one check:

```bash
npx @modelcontextprotocol/inspector --cli node apps/mcp-server/dist/stdio.js --method tools/list
npx @modelcontextprotocol/inspector --cli node apps/mcp-server/dist/stdio.js \
  --method tools/call --tool-name get_stock_levels --tool-arg low_only=true
```

Checked in December 2026: the first command lists all 8 tools, and the second returns the items that are low on stock.
