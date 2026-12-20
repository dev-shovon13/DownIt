"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { ArrowDownToLine, CircleCheck, Clock3, Film, Loader2, RotateCw } from "lucide-react";
import { toast } from "sonner";
import type { DownloadJob } from "@/types/media";
import { Button } from "@/components/ui/button";
import { PlatformIcon } from "@/components/brand/platform-icon";
import { effectiveStatus, STATUS_LABELS } from "@/lib/jobs/status";
import { copyFor } from "@/lib/errors/codes";
import { formatBytes, formatRemaining, formatTicketNumber } from "@/lib/utils/format";
import { useDownloads } from "@/lib/stores/downloads-store";
import { useNow } from "@/lib/hooks/use-now";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { KIND_LABEL, StatusMark } from "./ticket";

/**
 * The row's one action. Wide rows show icon + label (same vocabulary as the
 * format buttons); narrow rows show the icon, with the label as its name.
 */
function RowAction({
  label,
  name,
  icon,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { label: string; name: string; icon: React.ReactNode }) {
  return (
    <Button
      size="sm"
      aria-label={name}
      className={cn(
        "relative size-8 shrink-0 gap-1.5 rounded-lg p-0 after:absolute after:-inset-1.5 sm:size-9 sm:after:hidden @2xl:w-auto @2xl:min-w-28 @2xl:px-3",
        className,
      )}
      {...props}
    >
      {props.asChild ? (
        props.children
      ) : (
        <>
          {icon}
          <span className="hidden @2xl:inline">{label}</span>
        </>
      )}
    </Button>
  );
}

/**
 * Compact claim ticket for the homepage rail: one scannable row per job, with
 * the ticket's number, state and expiry, and a single action. The full ticket
 * lives on /history.
 */
export function TicketRow({ job, onAnalyzeAgain }: { job: DownloadJob; onAnalyzeAgain?: (url: string) => void }) {
  const now = useNow();
  const status = effectiveStatus(job.status, job.expiresAt, now);
  const retry = useDownloads((s) => s.retry);
  const saved = useDownloads((s) => Boolean(s.saved[job.id]));
  const markSaved = useDownloads((s) => s.markSaved);
  const [retrying, setRetrying] = useState(false);
  const ticketNo = formatTicketNumber(job.ticketNumber);
  const size = status === "ready" ? formatBytes(job.sizeBytes) : null;
  const remaining = now ? formatRemaining(job.expiresAt, now) : null;

  async function onRetry() {
    setRetrying(true);
    try {
      await retry(job.id);
    } catch (error) {
      toast.error("Couldn't retry", { description: error instanceof ApiError ? error.message : undefined });
    } finally {
      setRetrying(false);
    }
  }

  let meta: React.ReactNode;
  if (status === "ready") {
    meta = (
      <>
        {saved ? (
          <span className="inline-flex items-center gap-1 font-medium text-success">
            <CircleCheck className="size-3" aria-hidden />
            Downloaded
          </span>
        ) : null}
        {saved && remaining ? (
          <span aria-hidden className="@2xl:hidden">
            {" · "}
          </span>
        ) : null}
        {remaining ? <span>expires {remaining}</span> : null}
      </>
    );
  } else if (status === "processing") meta = "Preparing file";
  else if (status === "queued") meta = "Waiting to start";
  else if (status === "expired") meta = "File deleted";
  else meta = <span className="line-clamp-2 text-destructive-foreground">{job.error?.message || copyFor(job.error?.code ?? "").hint}</span>;

  let action: React.ReactNode = null;
  if (status === "ready" && job.downloadUrl) {
    const label = saved ? "Download again" : "Download";
    action = (
      <RowAction label={label} name={`${label}: ${ticketNo}`} icon={null} variant={saved ? "outline" : "default"} asChild className={cn(!saved && "font-semibold")}>
        <a href={job.downloadUrl} download={job.fileName ?? undefined} onClick={() => markSaved(job.id)} data-testid="ticket-download" data-saved={saved || undefined}>
          <ArrowDownToLine className="size-4" aria-hidden />
          <span className="hidden @2xl:inline">{label}</span>
        </a>
      </RowAction>
    );
  } else if (status === "processing" || status === "queued") {
    action = (
      <span className="flex size-8 shrink-0 items-center justify-center gap-1.5 text-xs text-muted-foreground sm:size-9 @2xl:w-auto @2xl:min-w-28" aria-hidden>
        {status === "processing" ? <Loader2 className="size-4 animate-spin text-primary motion-reduce:animate-none" data-testid="ticket-spinner" /> : <Clock3 className="size-4" />}
      </span>
    );
  } else if (status === "failed") {
    action = (
      <RowAction
        label="Retry"
        name={`Retry: ${ticketNo}`}
        variant="outline"
        onClick={onRetry}
        disabled={retrying}
        data-testid="ticket-retry"
        icon={retrying ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RotateCw className="size-4" aria-hidden />}
      />
    );
  } else if (status === "expired" && onAnalyzeAgain) {
    action = (
      <RowAction
        label="Analyze again"
        name="Analyze again"
        variant="ghost"
        onClick={() => onAnalyzeAgain(job.sourceUrl)}
        icon={<RotateCw className="size-4" aria-hidden />}
      />
    );
  }

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="ticket-row flex items-center gap-3 px-4 py-3 @2xl:gap-4 @2xl:px-5"
      data-status={status}
      data-testid="ticket"
      aria-label={`${ticketNo}, ${KIND_LABEL[job.kind]} ${job.formatLabel}, ${STATUS_LABELS[status]}`}
    >
      <div className="relative aspect-video w-16 shrink-0 self-start overflow-hidden rounded-md bg-muted @2xl:w-24 @2xl:self-center">
        {job.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={job.thumbnailUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center">
            <Film className="size-4 text-muted-foreground" aria-hidden />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="ticket-no font-mono text-[0.6875rem] font-semibold tracking-wide text-muted-foreground tabular-nums">
            {ticketNo}
          </span>
          <StatusMark status={status} />
        </div>
        <p className="mt-0.5 truncate text-sm font-medium" title={job.title}>
          {job.title}
        </p>
        <p className="spec mt-1 flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <PlatformIcon platform={job.platform} className="size-3 shrink-0" />
          <span className="truncate">
            {KIND_LABEL[job.kind]} · {job.formatLabel}
            {size ? ` · ${size}` : ""}
          </span>
        </p>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground @2xl:hidden" data-testid="ticket-meta">
          {meta}
        </p>
      </div>
      {/* Wide rows: the state gets its own column. */}
      <p className="hidden w-40 shrink-0 flex-col gap-0.5 text-xs leading-relaxed text-muted-foreground @2xl:flex" aria-hidden>
        {meta}
      </p>
      <div className="flex shrink-0 justify-end @2xl:w-36">{action}</div>
    </motion.li>
  );
}
