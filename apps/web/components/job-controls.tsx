"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { advanceDayAction, runAgentAction } from "../app/actions";
import { ActionForm } from "./action-form";

const REFRESH_MS = 2000;

/** The demo buttons. While a job is in progress, the page refreshes itself until it is done. */
export function JobControls({ pendingJobs }: { pendingJobs: string[] | null }) {
  const router = useRouter();
  const busy = pendingJobs !== null && pendingJobs.length > 0;

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [busy, router]);

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-start gap-3">
        <ActionForm action={advanceDayAction} label="Advance day" disabled={busy} />
        <ActionForm
          action={runAgentAction}
          label="Run agent now"
          variant="primary"
          disabled={busy}
        />
      </div>
      <p role="status" className="text-sm text-muted empty:hidden">
        {pendingJobs === null && "The agent service is not available."}
        {busy &&
          (pendingJobs.includes("manual-advance")
            ? "Replaying the next day's sales…"
            : "The agent is reviewing the stock. This can take a minute or two…")}
      </p>
    </div>
  );
}
