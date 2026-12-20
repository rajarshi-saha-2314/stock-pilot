# Architecture

## The system

```mermaid
flowchart LR
  owner([Shop owner])
  desktop([Claude Desktop])

  subgraph server [One server, Docker Compose]
    caddy[Caddy<br/>HTTPS and password]
    web[Dashboard<br/>Next.js]
    agent[Agent service<br/>worker, schedule, trigger]
    mcp[MCP server<br/>8 tools]
    forecast[Forecast service<br/>FastAPI, LightGBM]
    redis[(Redis<br/>job queue)]
    db[(Postgres)]
  end

  claude[Claude API]
  langfuse[LangFuse]
  s3[(S3<br/>model file)]

  owner --> caddy --> web
  desktop -- bearer token --> caddy -- /mcp --> mcp
  web -- "start a job" --> agent
  web -- "approve, edit, reject, receive" --> db
  web --> forecast
  agent <--> redis
  agent --> claude
  agent -- "the only tools it has" --> mcp
  mcp --> forecast
  mcp -- "read, save drafts" --> db
  agent -- "replay sales, record runs" --> db
  forecast -- "read sales" --> db
  s3 --> forecast
  agent -.-> langfuse
  mcp -.-> langfuse
```

| Part             | Folder              | Job                                                                                          |
| ---------------- | ------------------- | -------------------------------------------------------------------------------------------- |
| Dashboard        | `apps/web`          | Shows the shop. The only place where an order can be approved, edited, rejected or received. |
| Agent service    | `apps/agent`        | Advances the simulated day, runs the agent, and records every run.                           |
| MCP server       | `apps/mcp-server`   | Gives the agent and Claude Desktop the same 8 tools.                                         |
| Forecast service | `services/forecast` | Predicts 7 days of demand per item.                                                          |
| Ordering rules   | `packages/core`     | `checkDraft()`: pure functions, used by the MCP server and the dashboard.                    |
| Database         | `packages/db`       | Schema, migrations, catalog and seeding.                                                     |

## One night

```mermaid
sequenceDiagram
  autonumber
  participant Q as Job queue
  participant A as Agent service
  participant DB as Postgres
  participant C as Claude
  participant M as MCP server
  participant F as Forecast service
  actor O as Owner

  Q->>A: 23:30 India time: job "nightly" for a fixed date
  A->>DB: Advance one day: replay demand, sell stock, record lost sales
  A->>DB: Create an agent run
  A->>C: Review the stock and draft what is needed
  loop Until Claude is done
    C->>M: Tool call, such as get_stock_levels or check_draft
    M->>F: 7-day forecast, if needed
    M->>DB: Read stock, sales and orders
    M-->>C: Result
  end
  C->>M: draft_purchase_order
  M->>DB: Lock, run checkDraft(), save only if every rule passes
  alt A rule is broken
    M-->>C: Violations and suggested quantities
    C->>M: Corrected draft
  else All rules pass
    M-->>C: Saved as draft
  end
  C-->>A: Short summary for the owner
  A->>DB: Status, tool calls, tokens, cost, summary
  Note over O: Next morning
  O->>DB: Approve in the dashboard (checkDraft() runs again)
  O->>DB: Mark as received: the stock goes up
```

## Safety: several locks, not one promise

The system prompt tells the agent that it cannot place orders. Nothing depends on the agent obeying it:

1. **There is no tool for it.** The MCP server has no approve, reject, edit or receive tool. A test checks the list.
2. **The agent has no other tools.** All built-in tools (shell, files, web) are switched off, and only the 8 StockPilot tools are allowed. The run stops if the SDK ever reports another one.
3. **Rules are code.** `draft_purchase_order` runs `checkDraft()` and refuses a draft that breaks a rule, whatever the agent argues.
4. **The same rules run again on approval.** The shop may have changed since the night.
5. **The agent process gets few variables.** It sees neither the database password nor the LangFuse keys.

## Design choices that matter most

- **The job date is fixed when the job is created.** A retry after a crash repeats the same night instead of simulating a second one. A unique index in Postgres makes a second successful run of one night impossible.
- **One lock for money.** Every check of the budget locks the same settings row, so two drafts cannot both spend the last rupees.
- **The same feature code trains and serves the model.** `features.py` exists once, which rules out a difference between training and serving.
- **The agent and the model see sales, never demand.** A real shopkeeper does not know how many customers left without buying. Lost sales appear only in the evaluation and on the dashboard.

Every choice, with its reason, is in [DECISIONS.md](DECISIONS.md).
