"use client";

import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { ArrowRight } from "lucide-react";
import { useDownloads, selectJobs } from "@/lib/stores/downloads-store";
import { useShallow } from "zustand/react/shallow";
import { TicketRow } from "@/components/downloads/ticket-row";
import { Skeleton } from "@/components/ui/skeleton";
import { isActive } from "@/lib/jobs/status";

/** Faded rows previewing what a ticket will look like: an outline, never fake data. */
function GhostRows() {
  return (
    <div aria-hidden className="space-y-2.5">
      {[1, 0.55].map((opacity) => (
        <div key={opacity} className="flex items-center gap-3" style={{ opacity }}>
          <div className="aspect-video w-16 shrink-0 rounded-md border border-dashed border-hairline" />
          <div className="flex-1 space-y-2">
            <div className="h-2 w-12 rounded-full border border-dashed border-hairline" />
            <div className="h-2 w-3/4 rounded-full bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Recent tickets as a list: one scannable row per job, newest first. Rows lay
 * themselves out by the list's width (container queries). Full tickets, with
 * removal, live on /history.
 */
export function RecentTickets({ onAnalyzeAgain, limit = 5 }: { onAnalyzeAgain?: (url: string) => void; limit?: number }) {
  const jobs = useDownloads(useShallow(selectJobs));
  const loadState = useDownloads((s) => s.loadState);
  const active = jobs.filter((j) => isActive(j.status)).length;
  const shown = jobs.slice(0, limit);

  return (
    <section
      aria-labelledby="recent-title"
      className="@container overflow-hidden rounded-2xl border bg-card shadow-raised"
      data-testid="recent-tickets"
    >
      <div className="flex items-center justify-between gap-4 border-b border-border/70 px-4 py-3 @2xl:px-5">
        <h2 id="recent-title" className="flex items-baseline gap-2.5 text-sm font-semibold">
          Recent tickets
          {active ? (
            <span className="spec text-primary" data-testid="recent-active">
              {active} in progress
            </span>
          ) : null}
        </h2>
        {jobs.length ? (
          <Link
            href="/history"
            className="-my-1 inline-flex shrink-0 items-center gap-1 rounded-md py-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            {jobs.length > limit ? `All history (${jobs.length})` : "History"}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        ) : null}
      </div>
      {loadState === "loading" && !jobs.length ? (
        <div className="space-y-3 p-4">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="aspect-video w-16 rounded-md" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3.5 w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : shown.length ? (
        <ul className="divide-y divide-border/70">
          <AnimatePresence initial={false}>
            {shown.map((job) => (
              <TicketRow key={job.id} job={job} onAnalyzeAgain={onAnalyzeAgain} />
            ))}
          </AnimatePresence>
        </ul>
      ) : (
        <div className="grid items-center gap-6 p-5 @2xl:grid-cols-[minmax(0,1fr)_16rem] @2xl:gap-10 @2xl:p-6" data-testid="empty-state">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold">No tickets yet</h3>
            <p className="max-w-[56ch] text-sm leading-relaxed text-muted-foreground" data-testid="recent-empty">
              Analyze a link and choose a format. Each file gets a numbered ticket here and downloads by itself when
              it&apos;s ready. Files are deleted automatically when the ticket expires.
            </p>
          </div>
          <GhostRows />
        </div>
      )}
    </section>
  );
}
