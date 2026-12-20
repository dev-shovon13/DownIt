/** Job state machine (client-safe). */
import type { JobStatus } from "@/types/media";

const TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  queued: ["processing", "failed", "expired"],
  processing: ["ready", "failed", "queued"], // queued: stale-lock recovery
  ready: ["expired"],
  failed: ["queued", "expired"], // queued: retry
  expired: [],
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isActive(status: JobStatus): boolean {
  return status === "queued" || status === "processing";
}

export function isTerminal(status: JobStatus): boolean {
  return status === "ready" || status === "failed" || status === "expired";
}

/**
 * The status a client should display: a "ready" job whose expiry passed is
 * expired even if the cleanup sweep hasn't run yet.
 */
export function effectiveStatus(status: JobStatus, expiresAt: string | number | null, now = Date.now()): JobStatus {
  if (status !== "ready" || expiresAt == null) return status;
  const t = typeof expiresAt === "number" ? expiresAt : new Date(expiresAt).getTime();
  return Number.isFinite(t) && t <= now ? "expired" : status;
}

export const STATUS_LABELS: Record<JobStatus, string> = {
  queued: "Queued",
  processing: "Preparing",
  ready: "Ready",
  failed: "Failed",
  expired: "Expired",
};
