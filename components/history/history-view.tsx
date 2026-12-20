"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { History, Loader2, RotateCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import type { JobStatus } from "@/types/media";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Ticket } from "@/components/downloads/ticket";
import { useDownloads, selectJobs } from "@/lib/stores/downloads-store";
import { effectiveStatus } from "@/lib/jobs/status";
import { useNow } from "@/lib/hooks/use-now";
import { copyFor } from "@/lib/errors/codes";
import { cn } from "@/lib/utils";

const FILTERS: Array<{ value: "all" | "available" | "active" | "unavailable"; label: string; match: (s: JobStatus) => boolean }> = [
  { value: "all", label: "All", match: () => true },
  { value: "available", label: "Ready", match: (s) => s === "ready" },
  { value: "active", label: "In progress", match: (s) => s === "queued" || s === "processing" },
  { value: "unavailable", label: "Expired or failed", match: (s) => s === "expired" || s === "failed" },
];

export function HistoryView() {
  const router = useRouter();
  const now = useNow();
  const jobs = useDownloads(useShallow(selectJobs));
  const loadState = useDownloads((s) => s.loadState);
  const loadError = useDownloads((s) => s.loadError);
  const load = useDownloads((s) => s.load);
  const clear = useDownloads((s) => s.clear);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("all");
  const [clearing, setClearing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const counts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const f of FILTERS) result[f.value] = jobs.filter((j) => f.match(effectiveStatus(j.status, j.expiresAt, now))).length;
    return result;
  }, [jobs, now]);
  const active = FILTERS.find((f) => f.value === filter)!;
  const shown = jobs.filter((j) => active.match(effectiveStatus(j.status, j.expiresAt, now)));

  async function onClear() {
    setClearing(true);
    try {
      await clear();
      setConfirmOpen(false);
      toast.success("History cleared", { description: "All stored files were deleted." });
    } catch {
      toast.error("Couldn't clear history", { description: "Try again in a moment." });
    } finally {
      setClearing(false);
    }
  }

  const analyzeAgain = (url: string) => router.push(`/?url=${encodeURIComponent(url)}`);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-3xl font-semibold tracking-[-0.03em]">History</h1>
          <p className="max-w-[60ch] text-sm text-muted-foreground">
            Tickets created in this browser. Ready files can be downloaded until they expire; history itself is kept for
            a limited time and is never visible to anyone else.
          </p>
        </div>
        {jobs.length ? (
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="h-9 gap-1.5 self-start rounded-lg sm:self-auto" data-testid="clear-history">
                <Trash2 className="size-4" aria-hidden />
                Clear history
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="max-sm:top-auto! max-sm:bottom-[calc(0.75rem+env(safe-area-inset-bottom))] max-sm:max-w-[calc(100%-1.5rem)]! max-sm:translate-y-0! max-sm:data-open:slide-in-from-bottom-6 max-sm:data-open:zoom-in-100 max-sm:[&_[data-slot=alert-dialog-footer]_button]:h-11">
              <AlertDialogHeader>
                <AlertDialogTitle>Clear all history?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes {jobs.length} {jobs.length === 1 ? "ticket" : "tickets"} and permanently deletes any files
                  that are still stored. It can&apos;t be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault();
                    void onClear();
                  }}
                  disabled={clearing}
                  className="bg-destructive text-white hover:bg-destructive/90"
                  data-testid="confirm-clear"
                >
                  {clearing ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                  Clear history
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
      </div>

      {jobs.length ? (
        <div role="group" aria-label="Filter history" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:-mx-1 sm:px-1">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              aria-pressed={filter === f.value}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
                filter === f.value
                  ? "border-primary/40 bg-accent text-accent-foreground"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {f.label}
              <span className="font-mono text-[0.6875rem] tabular-nums opacity-80">{counts[f.value]}</span>
            </button>
          ))}
        </div>
      ) : null}

      {loadState === "loading" && !jobs.length ? (
        <div className="space-y-2.5" aria-busy="true" aria-label="Loading history" data-testid="history-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[6.5rem] w-full rounded-xl" />
          ))}
        </div>
      ) : loadState === "error" && !jobs.length ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-destructive/25 bg-card p-5" data-testid="history-error">
          <p className="font-semibold">{copyFor(loadError?.code ?? "INTERNAL").title}</p>
          <p className="text-sm text-muted-foreground">{copyFor(loadError?.code ?? "INTERNAL").hint}</p>
          <Button variant="outline" className="h-9 gap-1.5 rounded-lg" onClick={() => void load()}>
            <RotateCw className="size-4" aria-hidden /> Try again
          </Button>
        </div>
      ) : !jobs.length ? (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-hairline p-6" data-testid="history-empty">
          <span className="flex size-10 items-center justify-center rounded-xl bg-muted">
            <History className="size-5 text-muted-foreground" aria-hidden />
          </span>
          <div className="space-y-1">
            <p className="font-semibold">No tickets yet</p>
            <p className="text-sm text-muted-foreground">Analyze a link and prepare a file. It will show up here.</p>
          </div>
          <Button asChild className="h-9 rounded-lg">
            <Link href="/">Analyze a link</Link>
          </Button>
        </div>
      ) : shown.length ? (
        <div className="space-y-2.5" data-testid="history-list">
          <AnimatePresence initial={false}>
            {shown.map((job) => (
              <Ticket key={job.id} job={job} removable showThumb onAnalyzeAgain={analyzeAgain} />
            ))}
          </AnimatePresence>
        </div>
      ) : (
        <p className="py-6 text-sm text-muted-foreground">No tickets match this filter.</p>
      )}
    </div>
  );
}
