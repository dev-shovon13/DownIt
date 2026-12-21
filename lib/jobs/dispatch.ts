/**
 * Job dispatch for serverless hosting (Vercel). There is no worker process
 * there, so the request that queues a job also runs it: `after()` keeps the
 * function alive once the response is sent, up to the route's maxDuration.
 *
 * That is best-effort, so the job state in the database is the source of
 * truth: a job whose function died is recovered by runCleanup (stale
 * "processing" goes back to "queued"), and a queued job nobody picked up is
 * run by the next status poll (dispatchUpkeep).
 *
 * Self-hosted, both functions do nothing: the worker polls the queue.
 */
import crypto from "node:crypto";
import { after } from "next/server";
import { isServerless } from "@/lib/runtime";
import { listIdleQueuedJobs } from "./repository";
import { runCleanup, runJob } from "./runner";

const instanceId = `fn-${crypto.randomBytes(4).toString("hex")}`;
/** A queued job untouched for this long lost its trigger. */
const IDLE_QUEUED_MS = 30_000;
const CLEANUP_EVERY_MS = 60_000;
let lastCleanup = 0;

/** Serverless: runs the queued job once this response has been sent. */
export function dispatchJob(id: string): void {
  if (!isServerless()) return;
  after(async () => {
    try {
      await runJob(id, instanceId);
    } catch (error) {
      console.error(`[jobs] job ${id} could not run`, error);
    }
  });
}

/**
 * Serverless: after this response, expires old files (at most once a minute
 * per instance) and runs queued jobs whose trigger was lost.
 */
export function dispatchUpkeep(): void {
  if (!isServerless()) return;
  after(async () => {
    try {
      if (Date.now() - lastCleanup > CLEANUP_EVERY_MS) {
        lastCleanup = Date.now();
        await runCleanup();
      }
      const idle = await listIdleQueuedJobs(IDLE_QUEUED_MS);
      await Promise.allSettled(idle.slice(0, 2).map((id) => runJob(id, instanceId)));
    } catch (error) {
      console.error("[jobs] upkeep failed", error);
    }
  });
}
