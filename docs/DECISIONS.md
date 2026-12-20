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
