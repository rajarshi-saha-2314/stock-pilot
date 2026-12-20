// Small HTTP server behind the dashboard buttons. It only adds jobs to the queue and answers at
// once; the worker does the work. It has no login, so it must stay on the internal network.
import type { Db } from "@stockpilot/db";
import express from "express";
import { enqueueManualAdvance, enqueueManualAgent, type JobQueue } from "./queue.js";

export function createTriggerApp(queue: JobQueue, db: Db) {
  const app = express().disable("x-powered-by");

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/jobs/advance-day", async (_req, res) => {
    res.status(202).json({ jobId: await enqueueManualAdvance(queue, db) });
  });

  app.post("/jobs/run-agent", async (_req, res) => {
    res.status(202).json({ jobId: await enqueueManualAgent(queue, db) });
  });

  // Lets the dashboard show that something is still in progress
  app.get("/jobs", async (_req, res) => {
    const jobs = await queue.getJobs(["active", "waiting", "prioritized"]);
    // A job that finishes between BullMQ's two reads comes back as undefined
    res.json({ pending: jobs.flatMap((job) => job?.name ?? []) });
  });

  return app;
}
