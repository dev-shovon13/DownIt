"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useDownloads } from "@/lib/stores/downloads-store";
import { isActive } from "@/lib/jobs/status";
import { copyFor } from "@/lib/errors/codes";
import { formatTicketNumber } from "@/lib/utils/format";
import { DownloadingIcon } from "@/components/downloads/downloading-icon";

const POLL_MS = 1500;

/**
 * Loads history once and polls the status of in-flight jobs. Toasts only on
 * real status transitions reported by the server.
 */
export function JobPoller() {
  const load = useDownloads((s) => s.load);
  const refresh = useDownloads((s) => s.refresh);
  const saveIfWaiting = useDownloads((s) => s.saveIfWaiting);
  const activeIds = useDownloads((s) => s.order.filter((id) => isActive(s.jobs[id]?.status)).join(","));
  const inFlight = useRef(false);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!activeIds) return;
    const ids = activeIds.split(",");
    const timer = setInterval(async () => {
      if (inFlight.current || document.visibilityState === "hidden") return;
      inFlight.current = true;
      try {
        await Promise.all(
          ids.map(async (id) => {
            const before = useDownloads.getState().jobs[id]?.status;
            const job = await refresh(id);
            if (!job || job.status === before) return;
            const ticket = formatTicketNumber(job.ticketNumber);
            if (job.status === "ready") {
              const saved = saveIfWaiting(job);
              toast.success(saved ? `${ticket} is downloading` : `${ticket} is ready`, {
                description: job.formatLabel,
                icon: saved ? <DownloadingIcon /> : undefined,
              });
            } else if (job.status === "failed") {
              toast.error(`${ticket} failed`, { description: job.error?.message || copyFor(job.error?.code ?? "").hint });
            }
          }),
        );
      } finally {
        inFlight.current = false;
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [activeIds, refresh, saveIfWaiting]);

  return null;
}
