# Learnings

Real bugs and surprises: what broke, why, and how it was fixed.

## Phase 1: Scaffold

- **The newest TypeScript was the wrong TypeScript.** The latest release was 7.1, but `typescript-eslint` declares a peer range of `<6.1.0`. Checking peer dependencies before installing avoided a broken lint setup. Fix: pin `~6.0.3`.
- **`make` was blocked on the Windows dev machine.** An Application Control policy refuses to run `make.exe`. Fix: the real commands live in npm scripts and the Makefile only wraps them.

## Phase 2: Database

- **Vitest stopped starting after an unrelated `npm install`.** The error was "Cannot find native binding" from Rolldown. npm 11.6 had dropped all 28 optional platform packages from `package-lock.json` while adding new dependencies (npm/cli issue 4828). Reinstalling from that lockfile could not help, and restoring the old lockfile did not either, because the next `npm install` stripped it again. Comparing three isolated copies showed that resolving without an existing lockfile keeps every entry, with identical versions. The first fix was incomplete: deleting the lockfile is not enough while `node_modules` exists, and a broken lockfile was committed once more because the check only printed a count. Final fix: `npm run lock` resolves in an empty folder and fails if the Linux or Windows packages are missing.

## Phase 4: Forecast service

- **MLflow refused to start with a file store.** The plan was a plain `mlruns/` folder, but MLflow 3.18 raises an exception for it because that backend is in maintenance mode. Fix: a SQLite file inside `mlruns/`, which also supports the model registry.
- **The error barely grows with the horizon.** LightGBM scores about 10.9% WAPE both 1 and 7 days ahead. The sales follow stable weekly and yearly patterns, so most of what is left looks like daily noise that no horizon can predict.
- **A leakage test can pass for the wrong reason.** "Changing future sales does not change the forecast" also holds if the service ignores sales completely. A second test checks that changing past sales does change it.

## Phase 5: MCP server

- **Parallel tool calls are a race condition.** Checking the budget and then saving works for one draft at a time, but Claude can draft for several suppliers in the same turn, and each draft could see the same unspent budget. Fix: lock one row for the whole check-and-save, with a test that fires two drafts at once.
- **A failing test was itself wrong.** The test for pending stock expected one violation and got two, because its large orders also broke the test budget. The rules were right. Test data should trigger only the rule under test.

## Phase 6: Agent

- **Mocked tests cannot prove that the real SDK obeys its options.** To check without a key or any cost, the real SDK ran against a fake Anthropic API on localhost that tried `Bash`, `Write` and an invented `approve_order` tool. All three were refused, no file appeared, and only the StockPilot tools were offered to the model.
- **The newest version was wrong again.** `@opentelemetry/sdk-node` 0.303 belongs to OpenTelemetry 3, while the LangFuse SDK needs version 2. npm installed both without an error. Fix: `@opentelemetry/sdk-trace-node` 2.x, which also left a single copy of the OpenTelemetry API.
- **`env` in the Agent SDK replaces the environment; it does not extend it.** Forgetting that breaks `PATH`, but it is also a clean way to keep secrets out of the agent process.

## Phase 7: Jobs, worker and scheduler

- **A retried job can do the right thing on the wrong day.** The first design worked out "the next day" inside the job. A retry after a crash would then have advanced a second day. Fix: the date is fixed when the job is enqueued, and the job refuses if that day is already done.
- **BullMQ 6 rejects `:` in job ids.** Many examples still use ids like `nightly:2017-10-01`. Fix: dashes.

## Phase 9: Dashboard

- **The confirmation "Saved as 60: whole packs of 12" never appeared.** The edit form had the quantity as its React `key`, so saving replaced the whole form together with its message. All tests passed; only clicking through a real browser showed it. Fix: the key sits on the input alone.

## Phase 10: Docker

- **A fast failure was invisible in the dashboard.** In the containers, "Run agent now" without a key failed within milliseconds. The page loaded the last run and the pending jobs in parallel, saw the old run and then an empty queue, and stopped refreshing. Fix: ask for pending jobs first, so an empty answer proves that the data read afterwards is complete.

## Phase 14: Live checks

- **Another local project held four of the same ports.** Docker refused to start Redis and the forecast service. Worse, the tests would have connected to the other project's Redis on 6379 and written jobs into it. Fix: every published port can be moved with a variable, and the tests follow `REDIS_URL`.
- **The scheduler works even when nobody watches.** The stack was left running past 23:30, and the nightly job advanced the shop by one day on its own. Without a key, the run was recorded as failed instead of crashing, exactly as designed.
- **LangFuse renamed `LANGFUSE_HOST` to `LANGFUSE_BASE_URL` in its newer docs.** A key set under the new name would have been ignored silently, and traces sent to the EU region instead of the US one. Both names are accepted now.

## First deployment to AWS

- **The AWS CLI on Windows writes key files with `\r\n` line endings.** `ssh` then says `invalid format` and falls back to "Permission denied", which looks like a wrong key. Fix: strip the `\r` when saving the key.
- **"My IP" is not a fixed address for many home connections.** The SSH rule matched the address from a minute earlier and every connection timed out; the provider (Jio) rotates shared addresses. Ports 80 and 443, open to everyone, answered at the same time, which pointed at the rule and not the server.
- **Git Bash rewrites arguments that look like paths.** `/dev/sda1` reached AWS as `C:/Program Files/Git/dev/sda1`. Fix: `MSYS_NO_PATHCONV=1`.
- **DNS remembers "not found".** The home DNS server looked up the DuckDNS name before it existed, and the computer kept failing while every public resolver already had the address. Asking `1.1.1.1` directly, or curl's `--resolve`, tests the server without waiting.
- **New AWS accounts work differently.** In the new AWS experience there are no console passwords for IAM users (people are team members), a project has one Region, and the Free plan cannot be charged at all.
- **GitHub's OIDC subject is not always `repo:<owner>/<repo>:...`.** Repositories with immutable subjects send `repo:<owner>@<id>/<repo>@<id>:ref:refs/heads/main`, so a trust policy written from most examples (and AWS's own console wizard) rejects every run. `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` shows the format. The failed sign-in stopped the job before the firewall or the server were touched, so the mistake cost nothing.
