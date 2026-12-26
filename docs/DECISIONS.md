# Decisions

One line per choice: what was chosen and why.

## Phase 1: Scaffold

- **TypeScript 6.0, not 7**: `typescript-eslint` 8 only supports TypeScript below 6.1.
- **Node 26 in `.nvmrc`, `engines >= 24`**: 26 is the current LTS; 24 is still supported, so either works locally.
- **ES modules everywhere (`NodeNext`)**: the standard for new Node projects.
- **Makefile targets only wrap npm scripts**: every command also works on machines without `make`.
- **One root Vitest config**: one command runs every TypeScript test, with no per-package setup.
- **Secrets are empty in `.env.example`, plain settings show their default**: the file documents the defaults without ever holding a secret.
- **Local Postgres falls back to a well-known password, bound to `127.0.0.1`**: zero-config local setup; production will have no fallback.
- **Redis uses `noeviction`**: BullMQ requires it, because an evicted key is a lost job.
- **The forecast service installs its own `app/` in editable mode**: scripts and tests can import it without path tricks.
- **uv `link-mode = "copy"`**: hardlinks are unreliable in synced folders such as OneDrive.
- **`.gitattributes` forces LF**: files edited on Windows must also work inside Linux containers.

## Phase 2: Database

- **`drizzle-orm` 0.45 (stable), not the 1.0 release candidate**: a portfolio project should not depend on a pre-release.
- **Sales are scaled by 0.2 and rounded**: raw store-1 sales average 47 units per item per day; a fifth gives about 4 to 19, believable for one small shop.
- **Fast-selling Kaggle items are mapped to fast-moving products**: milk, bread and Maggi sell most; ghee, coffee and basmati sell least.
- **`settings.sim_date` is the last finished day, so it is seeded as `SIM_START_DATE` minus 1**: the first cycle then replays `2017-10-01` itself, and "forecast as of `sim_date`" never includes an unfinished day.
- **`purchase_orders` has an extra `sim_date` column**: budget weeks follow the simulated date, and orders drafted from a chat have no agent run to take it from.
- **Historical demand is assumed equal to sales**: the dataset does not record past stockouts.
- **Default weekly budget is ₹1,20,000**: a typical week of demand costs about ₹1,34,000 at purchase price, so the agent has to prioritise.
- **Opening stock is 7 days of the last 28 days' average, capped at `max_stock`**: the cap keeps milk and other perishables at realistic levels.
- **`npm run db:setup` migrates and then seeds in one transaction**: a crash cannot leave a half-filled database that looks seeded.
- **Each integration test file creates its own database**: tests run in parallel and never touch development data.
- **Integration tests skip without Postgres locally, but fail in CI**: a skipped suite in CI would look like a pass.

## Phase 3: Constraints

- **`checkDraft()` reports every violation at once**: the agent can fix a draft in one revision instead of finding problems one by one.
- **`adjustedLines` fixes per-item rules only, never the budget**: deciding what to cut when money is short is a judgement call for the agent or the owner.
- **Two extra rules, `UNKNOWN_ITEM` and `WRONG_SUPPLIER`**: an LLM can invent an id or mix suppliers, and neither must reach a saved order.
- **A shelf life longer than the 7-day forecast uses the average forecast day for the remaining days**: the simplest reasonable extension.
- **An item may appear only once per draft**: two lines could each pass `MAX_STOCK` while breaking it together.
- **The clock moves with one conditional `UPDATE`**: the database settles races, so a day can never be replayed twice.

## Phase 4: Forecast service

- **MLflow stores runs in SQLite inside `mlruns/`, not in plain files**: MLflow 3.18 refuses the file store and recommends a database. Everything stays local and gitignored.
- **Training reads scaled sales from Postgres, not the CSV**: the scaling rule exists in one place, the TypeScript import.
- **LightGBM settings were fixed up front and not tuned on the validation window**: tuning there would make the reported scores too optimistic.
- **Poisson objective**: sales are counts, and predictions cannot go below zero.
- **WAPE picks the winner**: it weighs errors by volume and allows zero-sales days, unlike MAPE.
- **`train.py` exports nothing unless LightGBM beats both baselines**: a model that loses to a simple average should not ship.
- **MLflow and scikit-learn are dev dependencies**: serving does not need them, which keeps the Docker image smaller. MAE and WAPE are one line of pandas each.
- **API tests run the real SQL on SQLite**: the no-future-data test covers the actual query, and Python tests need no server.
- **`/forecast` refuses a date whose sales are not recorded yet**: treating missing days as zero sales would quietly lower the forecast.
- **`/health` returns 503 when the model or the database is missing**: Docker and the deploy script can rely on the status code.

## Phase 5: MCP server

- **Stateless Streamable HTTP, one server object per request**: runs cannot share state, and a restart loses nothing.
- **`draft_purchase_order` locks the settings row while it checks and saves**: Claude can call tools in parallel, and two drafts must not both spend the last of the budget.
- **Pending drafts count as incoming stock and as used budget**: the owner may still approve them, and otherwise the agent would order the same items every night.
- **An order belongs to the budget week it was drafted in**: approving it later does not move its cost to another week.
- **Every tool output is parsed with its Zod schema**: unlisted fields are dropped, so hidden demand cannot leak by accident.
- **Rule violations are normal results, not tool errors**: the agent needs the violation list and the suggested quantities to revise its draft.
- **`max_drafts_per_run` is enforced by the server**: a confused agent cannot flood the owner with drafts.
- **Tokens are hashed before the constant-time comparison**: `timingSafeEqual` needs equal lengths, and the length itself should not leak either.
- **Express is a direct dependency**: the MCP SDK already uses it for its HTTP examples.
- **Shared reads such as inventory and budget live in `packages/core`**: the dashboard and the agent see the same numbers.

## Phase 6: Agent

- **`tools: []` plus an explicit list of eight allowed tools**: no built-in tool exists for the agent, and a new MCP tool is not allowed until someone adds it to the list.
- **`permissionMode: "dontAsk"`**: anything outside the list is denied at once. A nightly job has nobody to answer a prompt.
- **`settingSources: []`, `strictMcpConfig` and `skills: []`**: the agent behaves the same on every machine, whatever Claude settings are installed there.
- **The agent process gets an allow-list of environment variables**: database and LangFuse secrets never reach it.
- **A run without `ANTHROPIC_API_KEY` fails before the SDK starts**: the SDK could otherwise use a personal Claude login found on the machine.
- **The run stops if the SDK reports any unexpected tool**: a second lock in case an SDK update changes a default.
- **Tokens are summed from `modelUsage`, with cached tokens counted as input**: the SDK types recommend it over `usage`.
- **A timer races the agent instead of only aborting it**: a stream that ignores the abort cannot block the queue.
- **A failed run is a stored result, not an exception**: the owner sees the failure in the dashboard, and saved drafts stay.

## Phase 7: Jobs, worker and scheduler

- **Job ids use dashes (`nightly-2017-10-01`), not colons**: BullMQ 6 rejects ids that contain `:`.
- **The 23:30 alarm only enqueues a `nightly` job with a fixed date**: if the date were worked out while running, a retry after a crash would advance a second day.
- **`runNightly` can be repeated safely**: a retry sees that the day already advanced and runs only the missing agent part.
- **Finished and failed jobs are removed from Redis**: BullMQ silently ignores a new job whose id is still stored, so an old failure would block every retry.
- **A day advances in one transaction, clock first**: the clock's row lock makes a second caller wait and then refuse.
- **Runs left as `running` are marked as failed when the worker starts**: only one worker exists, so they must have been cut off.
- **Worker, schedule and HTTP trigger share one process**: one small container is enough for one shop.
- **A failed agent run does not fail the job**: the failure is recorded, and the owner can press "Run agent now".

## Phase 8: Observability

- **The LangFuse trace id is derived from the run id**: the agent and the MCP server are separate processes, and both reach the same trace with only `x-run-id`.
- **The run is recorded as a `generation`**: in LangFuse only generations carry tokens and cost. Tool calls appear next to it on the same trace.
- **Tracing problems are logged and never thrown**: monitoring must not be able to stop the shop's orders.
- **Prompts come from LangFuse with a 5-minute cache and the repo file as fallback**: a prompt can change without a deployment, and an outage does not matter.
- **Chats from Claude Desktop get their own traces (`stockpilot-chat`)**: they belong to no agent run.

## Phase 9: Dashboard

- **Decision logic lives in `lib/orders.ts`, and the server actions only validate input and call it**: the logic can be tested against a real database without Next.js.
- **Approve and edit lock the same settings row as the agent's draft tool**: two decisions at the same moment cannot both spend the last of the budget.
- **An order is checked without counting itself**: otherwise its own cost and quantities would be counted twice.
- **Rejected quantities are never saved**: an edit is rounded up to whole packs, and if the order then breaks a rule the old quantity stays.
- **Pages read the database directly and are never cached**: one owner and live numbers, so an API layer would add nothing.
- **Polling only while a job is pending**: the page refreshes every 2 seconds until the agent is done. Simpler than websockets.
- **Seeding and migrations moved to `@stockpilot/db/seed`**: they read files from the repo, and the Next.js bundler followed those paths.
- **No component library, light and dark from the system setting**: six small pages do not need more. A status is always an icon with a word, never colour alone.
- **`next dev` listens on 127.0.0.1 only**: the dashboard has no login of its own, so it must not be open to the local network.

## Phase 10: Docker

- **The `migrate` service reuses the MCP server image**: it already contains the database package, so there is no fifth image to build and publish.
- **Each container gets only the variables it needs, listed one by one**: the Claude key reaches the agent container and no other.
- **The agent container publishes no port**: its job trigger has no login. Other ports are bound to 127.0.0.1.
- **Local fallbacks for the database password and MCP token**: `docker compose up` works without a `.env`. The production file has no fallbacks and refuses to start without real values.
- **Debian slim images, not Alpine**: LightGBM and the Claude Code binary are built for glibc. The unused musl copy of Claude Code (about 300 MB) is deleted from the agent image.
- **Health checks are part of the images**: the local, eval and production stacks share them.
- **`npm run infra:up` starts only Postgres and Redis**: enough for developing on the host.

## Phase 11: Evaluation

- **The eval stack has its own Postgres container, in memory and on another port**: the simulation cannot reach the demo database, and nothing is left behind.
- **`eval-sim` refuses any database without "eval" in its name**: it drops the database it is pointed at.
- **The whole agent path is real in the simulation**: real MCP server over HTTP, real forecast model, real `runAgent()`. Only the owner is automated.
- **Orders arrive in the morning, lead time days after the evening they were drafted, for both policies**: the same rule for both is what makes the comparison fair.
- **Waste is tracked in batches (FIFO) by the evaluation only, and expired units leave the stock**: the app stores one total per item, as a small shop would.
- **The opening stock counts as fresh**: its real age is unknown, and both policies start with the same.
- **The reorder-point baseline skips the ordering rules**: it shows what a plain rule of thumb does, including orders that spoil.
- **A "first draft" is the first `draft_purchase_order` call per supplier in a run**: corrected second tries do not count.
- **The simulation stops if the very first agent run fails**: a wrong key would otherwise produce two weeks of empty results.

## Phase 12: CI

- **CI uses made-up sales (`SEED_MODE=fixture`)**: the Kaggle licence does not allow publishing the file, and CI needs no secret.
- **CI builds every app, not only the dashboard**: a service that no longer compiles should fail before the deploy step.

## Phase 13: Production

- **Deploy starts from the finished CI run and uses its exact commit**: a newer push cannot slip in untested.
- **Images are tagged with the commit and `latest`**: the server runs an exact version, and going back is one variable.
- **The deploy job skips itself while the EC2 secrets are missing**: `main` stays green before a server exists.
- **SSH host keys are accepted on first contact**: GitHub's machines start empty every time. Pinning the key would be stricter but adds a manual step.
- **Port 22 stays limited to the owner's address by default**: GitHub's addresses change, so automatic deployment needs a wider rule. The guide explains both options.
- **The dashboard password protects everything except `/mcp`**: the MCP server checks its own token.
- **`train.csv` is copied to the server by hand**: the licence does not allow it in an image or a repository.
- **Memory limits add up to about 2 GB**: measured use is far lower (about 400 MB when idle, and 227 MB at most for the agent with a fake API).

## Phase 14: Live checks

- **`LANGFUSE_BASE_URL` is accepted as well as `LANGFUSE_HOST`**: newer LangFuse docs use the first name, and a missed rename would silently send traces to the wrong region.
- **Every port published on the host can be moved with a variable**: a second local project used 3000, 5433, 6379 and 8000. Docker-internal ports stay fixed.

## First deployment to AWS

- **The server uses standard CPU credits, IMDSv2 and an encrypted disk**: `t3` servers default to _unlimited_ credits, which bill extra under long load; the other two cost nothing and close common gaps.
- **The role may read one file, not the whole bucket**: the forecast service needs only `model.joblib`.
- **A `t3.small` on the Free plan**: bigger Free plan types such as `c7i-flex.large` would use the US$100 credit three to four times faster, and 2 GB plus swap was enough.
- **The dashboard password is set by `scripts/set-password.sh` on the server**: the password goes to Caddy through stdin, so it never appears on screen, in a chat log or in the process list.
- **Random secrets are made on the server, and the API key is piped there from the local `.env`**: no secret is ever printed.
- **The images stay public on GHCR**: the code is public anyway, and the server then needs no GitHub token.
- **Automatic deploys open port 22 for the GitHub runner only, during the deploy**: GitHub signs in to AWS with OpenID Connect, so it holds no AWS keys, and its role can only add and remove rules on the one security group. Opening the port to everyone would have been simpler, but bots scan it all day.
