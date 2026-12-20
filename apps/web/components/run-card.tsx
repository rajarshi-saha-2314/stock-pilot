import { env } from "@stockpilot/db";
import { formatDay, formatNumber, formatTime } from "../lib/format";
import type { Run } from "../lib/queries";
import { Card, StatusBadge } from "./ui";

const TRIGGERS = { nightly: "Nightly run", manual: "Started by you", eval: "Evaluation" };

export function RunCard({ run }: { run: Run }) {
  const facts = [
    ["Tool calls", formatNumber(run.numToolCalls)],
    ["Tokens in / out", `${formatNumber(run.inputTokens)} / ${formatNumber(run.outputTokens)}`],
    ["Cost", `$${run.costUsd.toFixed(4)}`],
  ];
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2>{formatDay(run.simDate)}</h2>
        <StatusBadge status={run.status} />
        <span className="text-sm text-muted">
          {TRIGGERS[run.trigger]}, {formatTime(run.startedAt)}
        </span>
      </div>
      {run.summary && <p className="mt-3 whitespace-pre-line">{run.summary}</p>}
      {run.error && <p className="mt-3 text-critical-ink">{run.error}</p>}
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-1.5">
            <dt className="text-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {run.langfuseTraceId && (
          <a
            className="text-accent underline"
            href={`${env("LANGFUSE_HOST", "https://cloud.langfuse.com")}/trace/${run.langfuseTraceId}`}
          >
            Open trace in LangFuse
          </a>
        )}
      </dl>
    </Card>
  );
}
