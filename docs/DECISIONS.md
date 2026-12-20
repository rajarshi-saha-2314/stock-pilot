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
- **The forecast service is a uv application (`package = false`)**: it is run from source and never published.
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
