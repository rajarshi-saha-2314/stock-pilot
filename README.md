# StockPilot

**An AI agent that reviews a kirana shop's stock every night and drafts the purchase orders. The owner approves them in the morning.**

Live demo: _coming soon_

Small shops decide what to reorder by gut feel. Popular items run out, and milk and bread expire on the shelf. StockPilot reads the day's sales, forecasts demand, applies the shop's rules, and writes draft orders with a reason for every line:

> Forecast 42 units over 7 days, on hand 8, shelf life 4 days → order 30 (rounded to pack of 6)

## How it works

```mermaid
flowchart LR
  sales[Day's sales] --> agent
  subgraph night [Every night]
    agent[Claude agent] -- asks through MCP tools --> tools[Stock, sales, forecast]
    tools --> agent
    agent -- draft --> rules{Ordering rules}
    rules -- rule broken --> agent
  end
  rules -- valid --> draft[Draft order]
  draft --> owner([Owner approves, edits or rejects])
  owner --> order[Order]
```

Three layers, each doing what it is best at:

| Layer             | What it does                                                           | Built with                      |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------- |
| **Deterministic** | Enforces budget, pack size, shelf life and shelf space. Never guesses. | Pure TypeScript functions       |
| **Predictive ML** | Forecasts 7 days of demand for each of 50 items                        | LightGBM behind FastAPI         |
| **Agentic LLM**   | Weighs priorities, builds the orders and explains them                 | Claude Agent SDK with MCP tools |

See [ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full system and a diagram of one night.

## Why the agent can't place orders

A wrong order costs the shop real money, so a person always makes the final decision. This is built into the system, not just written in the prompt:

- The MCP server has **no tool** to approve, edit or receive an order. Only the dashboard can do that.
- The agent has **no other tools**: no shell, no files, no web.
- The rules run **in code** when a draft is saved, and again when the owner approves it. The agent cannot argue its way past them.

Tests cover all three.

## Results

**Forecast.** LightGBM against two simple baselines on three months of unseen sales. WAPE is the total error as a share of total sales, and MAE is the average error per item and day. Lower is better.

| Model                  |      WAPE | MAE (units) |
| ---------------------- | --------: | ----------: |
| 7-day moving average   |     15.4% |        1.90 |
| Same weekday last week |     14.6% |        1.81 |
| **LightGBM**           | **10.9%** |    **1.35** |

**Agent.** A 14-day simulation compares the agent with a simple "reorder below 3 days" rule. The results follow after the first live run.

All numbers are in [EVAL_RESULTS.md](docs/EVAL_RESULTS.md).

## Run it yourself

You need [Docker](https://docs.docker.com/get-docker/) and, for the agent, an [Anthropic API key](https://console.anthropic.com).

```bash
git clone https://github.com/rajarshi-saha-2314/stock-pilot.git
cd stock-pilot
cp .env.example .env   # set ANTHROPIC_API_KEY, and SEED_MODE=fixture for made-up sales
docker compose up --build
```

Open <http://localhost:3000>. Press **Advance day** to live through one day of sales, then **Run agent now**, and review the drafts. Without an API key everything works except the agent, whose run is recorded as failed.

To use the real sales history, download `train.csv` from the Kaggle competition [Store Item Demand Forecasting Challenge](https://www.kaggle.com/c/demand-forecasting-kernels-only), place it in `data/raw/`, and keep `SEED_MODE=kaggle`. The file is not included because its licence does not allow it.

<details>
<summary>Develop without rebuilding containers</summary>

You need Node 24 or newer and [uv](https://docs.astral.sh/uv/).

```bash
npm ci
cd services/forecast && uv sync && cd ../..
npm run infra:up      # only Postgres and Redis
npm run seed
npm test              # TypeScript tests
npm run forecast:test # Python tests
```

`make` offers the same as short commands: `setup`, `dev`, `seed`, `train`, `eval`, `sim`, `test` and `lint`. No test calls a paid API.

</details>

## Tech stack

| Area           | Tools                                                             |
| -------------- | ----------------------------------------------------------------- |
| Agent          | Claude Agent SDK, MCP (Streamable HTTP and stdio), Zod            |
| Forecast       | Python 3.12, LightGBM, FastAPI, pandas, MLflow                    |
| Dashboard      | Next.js, React, Tailwind CSS                                      |
| Data and jobs  | PostgreSQL, Drizzle ORM, Redis, BullMQ                            |
| Observability  | LangFuse: one trace per run with every tool call, tokens and cost |
| Infrastructure | Docker Compose, GitHub Actions, AWS EC2 and S3, Caddy             |
| Quality        | Vitest, pytest, ESLint, Prettier, Ruff, strict TypeScript         |

## Known limitations

- **Demand is censored.** When an item runs out, the shop sees only what it sold, not what it could have sold. The forecast and the agent see sales only, as a real shop would, so they underestimate items that often run out. Lost sales are measured for the evaluation but hidden from both.
- **The clock is simulated.** The shop replays real sales from October 2017, one day at a time.
- **Quantities are scaled.** The Kaggle sales have no units, so they are multiplied by 0.2 and mapped to a made-up catalog of 50 products.
- **There is one shop.** No accounts, no second store, and no real connection to suppliers.
- **Expired stock is not removed in the demo.** Shelf life limits what may be ordered, but only the evaluation tracks and discards expired units.

## What broke and what I learned

- **Two drafts could spend the same money.** Claude can call tools in parallel, so two drafts could both see the last of the budget. A database lock around the check and the save fixed it.
- **A retry could have skipped a day.** A job that works out "tomorrow" while it runs does the wrong thing when it is repeated. The date is now fixed when the job is created.
- **Mocked tests do not prove that a sandbox holds.** I ran the real Agent SDK against a fake Claude API that tried to use a shell, write a file and call an invented `approve_order` tool. All three were refused.
- **Some bugs only show in a browser.** All tests passed while a confirmation message never appeared on the page.

More in [LEARNINGS.md](docs/LEARNINGS.md).

## Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md): how the parts work together
- [DEPLOY_AWS.md](docs/DEPLOY_AWS.md): step-by-step deployment to one EC2 server
- [CLAUDE_DESKTOP.md](docs/CLAUDE_DESKTOP.md): chat with the shop from Claude Desktop
- [EVAL_RESULTS.md](docs/EVAL_RESULTS.md): all evaluation numbers
- [DECISIONS.md](docs/DECISIONS.md): every design choice and its reason

## Licence

[MIT](LICENSE)
