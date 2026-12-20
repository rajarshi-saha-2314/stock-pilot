// Talks to the agent service over the internal network. It only puts jobs into its queue.
import { env } from "@stockpilot/db";
import type { ActionResult } from "./orders";

const call = (path: string, init?: RequestInit) =>
  fetch(new URL(path, env("AGENT_URL", "http://127.0.0.1:3002")), {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });

export async function requestJob(job: "advance-day" | "run-agent"): Promise<ActionResult> {
  const response = await call(`/jobs/${job}`, { method: "POST" }).catch(() => null);
  return response?.ok
    ? { ok: true, message: "" } // the page itself shows the progress
    : { ok: false, message: "The agent service is not available." };
}

/** Names of the jobs that are queued or running. Null when the service cannot be reached. */
export async function getPendingJobs(): Promise<string[] | null> {
  try {
    const response = await call("/jobs");
    if (!response.ok) return null;
    return ((await response.json()) as { pending: string[] }).pending;
  } catch {
    return null;
  }
}
