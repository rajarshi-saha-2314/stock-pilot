import Link from "next/link";
import { JobControls } from "../components/job-controls";
import { RunCard } from "../components/run-card";
import { BudgetMeter, Card, Empty, LowBadge, Notice, StatTile } from "../components/ui";
import { getPendingJobs } from "../lib/agent-service";
import { formatDay, formatNumber, formatRupees } from "../lib/format";
import { countDrafts, getBudget, getInventoryOrNull, getLostSales, listRuns } from "../lib/queries";

export default async function OverviewPage() {
  // Asked first: if nothing is pending now, everything read below already includes the last job
  const pendingJobs = await getPendingJobs();
  const budget = await getBudget();
  const [inventory, lost, drafts, [lastRun]] = await Promise.all([
    getInventoryOrNull(),
    getLostSales(budget.simDate),
    countDrafts(),
    listRuns(1),
  ]);
  const low = inventory?.filter((row) => row.isLow) ?? [];

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1>{formatDay(budget.simDate)}</h1>
          <p className="text-muted">Last finished day in the simulated shop</p>
        </div>
        <JobControls pendingJobs={pendingJobs} />
      </div>

      {!inventory && <Notice>Forecasts are not available, so low stock cannot be shown.</Notice>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="sm:col-span-2 lg:col-span-1">
          <BudgetMeter used={budget.used} total={budget.total} />
        </Card>
        <StatTile label="Drafts to review" value={formatNumber(drafts)} />
        <StatTile
          label="Items low on stock"
          value={inventory ? formatNumber(low.length) : "–"}
          note="Less than 3 days of forecast demand"
        />
        <StatTile
          label="Lost sales, last 7 days"
          value={`${formatNumber(lost.units)} units`}
          note={`${formatRupees(lost.value)} at purchase cost`}
        />
      </div>

      {drafts > 0 && (
        <Link
          href="/drafts"
          className="inline-flex min-h-11 items-center justify-self-start rounded-lg bg-accent px-4 font-medium text-on-accent"
        >
          Review {drafts} {drafts === 1 ? "draft" : "drafts"}
        </Link>
      )}

      {low.length > 0 && (
        <Card>
          <h2>Low on stock</h2>
          <ul className="mt-2 divide-y divide-line">
            {low.slice(0, 10).map((row) => (
              <li key={row.itemId} className="flex flex-wrap items-center gap-x-3 py-2">
                <span className="font-medium">{row.name}</span>
                <LowBadge />
                <span className="text-sm text-muted sm:ml-auto">
                  {row.onHand} on hand, {row.incoming} on order, lasts {row.daysOfCover} days
                </span>
              </li>
            ))}
          </ul>
          {low.length > 10 && (
            <Link href="/inventory" className="text-sm text-accent underline">
              See all {low.length}
            </Link>
          )}
        </Card>
      )}

      <h2>Last agent run</h2>
      {lastRun ? <RunCard run={lastRun} /> : <Empty>The agent has not run yet.</Empty>}
    </>
  );
}
