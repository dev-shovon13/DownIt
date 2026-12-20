"use client";

import { useState } from "react";
import { motion } from "motion/react";
import {
  ArrowDownToLine,
  CircleCheck,
  Clock3,
  Loader2,
  RotateCw,
  X,
  Link2,
} from "lucide-react";
import { toast } from "sonner";
import type { DownloadJob, JobStatus } from "@/types/media";
import { Button } from "@/components/ui/button";
import { PlatformIcon } from "@/components/brand/platform-icon";
import { STATUS_LABELS, effectiveStatus } from "@/lib/jobs/status";
import { copyFor } from "@/lib/errors/codes";
import {
  formatBytes,
  formatRemaining,
  formatTicketNumber,
  formatTime,
  formatDateTime,
} from "@/lib/utils/format";
import { useDownloads } from "@/lib/stores/downloads-store";
import { useNow } from "@/lib/hooks/use-now";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

export const KIND_LABEL = {
  video: "Video",
  audio: "Audio",
  caption: "Captions",
} as const;

export function StatusMark({ status }: { status: JobStatus }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium"
      data-testid="ticket-status"
    >
      <span
        aria-hidden
        className={cn(
          "inline-block size-2 rounded-full",
          status === "queued" && "border border-dashed border-muted-foreground",
          status === "processing" && "animate-pulse bg-primary motion-reduce:animate-none",
          status === "ready" && "bg-success",
          status === "failed" && "bg-destructive",
          status === "expired" && "border border-muted-foreground/60",
        )}
      />
      <span
        className={cn(
          status === "ready" && "text-foreground",
          status === "failed" && "text-destructive-foreground",
          (status === "queued" ||
            status === "processing" ||
            status === "expired") &&
            "text-muted-foreground",
        )}
      >
        {STATUS_LABELS[status]}
      </span>
    </span>
  );
}

export interface TicketProps {
  job: DownloadJob;
  /** Show the remove control (history views). */
  removable?: boolean;
  /** Show the thumbnail (history views, where the media card isn't on screen). */
  showThumb?: boolean;
  onAnalyzeAgain?: (url: string) => void;
}

export function Ticket({
  job,
  removable = false,
  showThumb = false,
  onAnalyzeAgain,
}: TicketProps) {
  const now = useNow();
  const status = effectiveStatus(job.status, job.expiresAt, now);
  const retry = useDownloads((s) => s.retry);
  const remove = useDownloads((s) => s.remove);
  const saved = useDownloads((s) => Boolean(s.saved[job.id]));
  const markSaved = useDownloads((s) => s.markSaved);
  const [pending, setPending] = useState<"retry" | "remove" | null>(null);
  const ticketNo = formatTicketNumber(job.ticketNumber);
  const size = formatBytes(job.sizeBytes);
  const remaining = now ? formatRemaining(job.expiresAt, now) : null;

  async function onRetry() {
    setPending("retry");
    try {
      await retry(job.id);
    } catch (error) {
      toast.error("Couldn't retry", {
        description: error instanceof ApiError ? error.message : undefined,
      });
    } finally {
      setPending(null);
    }
  }

  async function onRemove() {
    setPending("remove");
    try {
      await remove(job.id);
      toast(`${ticketNo} removed from history`);
    } catch (error) {
      toast.error("Couldn't remove it", {
        description: error instanceof ApiError ? error.message : undefined,
      });
      setPending(null);
    }
  }

  let meta: React.ReactNode;
  if (status === "failed") {
    meta = (
      <span className="text-destructive-foreground">
        {job.error?.message || copyFor(job.error?.code ?? "").title}
      </span>
    );
  } else if (status === "ready") {
    meta = (
      <>
        Valid until {formatTime(job.expiresAt)}
        {remaining ? <span> · {remaining}</span> : null}
      </>
    );
  } else if (status === "expired") {
    meta = (
      <>
        File deleted
        {job.expiresAt ? ` at ${formatDateTime(job.expiresAt)}` : ""}
      </>
    );
  } else {
    meta = <>Issued {formatTime(job.createdAt)}</>;
  }

  // The ticket lays itself out by the width it's given (container queries), not the
  // screen: a narrow side rail and a phone both get the boarding-pass form.
  return (
    <div className="@container">
      <motion.article
        layout="position"
        initial={{ opacity: 0, y: -6, clipPath: "inset(0 0 100% 0)" }}
        animate={{ opacity: 1, y: 0, clipPath: "inset(0 0 0% 0)" }}
        exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.15 } }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="ticket"
        data-status={status}
        data-testid="ticket"
        aria-label={`${ticketNo}, ${KIND_LABEL[job.kind]} ${job.formatLabel}, ${STATUS_LABELS[status]}`}
      >
        <div className="flex min-w-0 gap-3 p-3.5 pr-4 @lg:p-4">
          {showThumb ? (
            <div className="relative aspect-video w-20 shrink-0 self-start overflow-hidden rounded-md bg-muted @lg:w-24">
              {job.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={job.thumbnailUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
              ) : null}
            </div>
          ) : null}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-2.5">
              <span className="ticket-no font-mono text-xs font-semibold tracking-wide text-foreground tabular-nums">
                {ticketNo}
              </span>
              <StatusMark status={status} />
              {removable ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="-my-1 ml-auto size-7 rounded-md text-muted-foreground"
                  onClick={onRemove}
                  disabled={pending !== null}
                  aria-label={`Remove ${ticketNo} from history`}
                  data-testid="ticket-remove"
                >
                  {pending === "remove" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <X className="size-3.5" />
                  )}
                </Button>
              ) : null}
            </div>
            <p className="truncate text-sm font-medium" title={job.title}>
              {job.title}
            </p>
            <p className="spec flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
              <PlatformIcon platform={job.platform} className="size-3" />
              <span>{KIND_LABEL[job.kind]}</span>
              <span aria-hidden>·</span>
              <span>{job.formatLabel}</span>
              {size && status === "ready" ? (
                <>
                  <span aria-hidden>·</span>
                  <span>{size}</span>
                </>
              ) : null}
            </p>
            <p
              className="text-xs text-muted-foreground"
              data-testid="ticket-meta"
            >
              {meta}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 px-3.5 @lg:flex-col @lg:justify-center @lg:gap-1.5 @lg:p-3 @lg:text-center">
          {status === "ready" && job.downloadUrl ? (
            saved ? (
              <>
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="order-last ml-auto h-9 rounded-lg px-3.5 text-[0.8125rem] @lg:order-none @lg:ml-0 @lg:w-full @lg:px-2"
                  data-testid="ticket-download"
                  data-saved="true"
                >
                  <a
                    href={job.downloadUrl}
                    download={job.fileName ?? undefined}
                    onClick={() => markSaved(job.id)}
                  >
                    Download again
                  </a>
                </Button>
                <span className="inline-flex items-center gap-1 text-[0.6875rem] font-medium text-success">
                  <CircleCheck className="size-3" aria-hidden />
                  Downloaded
                </span>
              </>
            ) : (
              <>
                <Button
                  asChild
                  size="sm"
                  className="order-last ml-auto h-9 gap-1.5 rounded-lg px-4 font-semibold @lg:order-none @lg:ml-0 @lg:w-full @lg:px-3"
                  data-testid="ticket-download"
                >
                  <a
                    href={job.downloadUrl}
                    download={job.fileName ?? undefined}
                    onClick={() => markSaved(job.id)}
                  >
                    <ArrowDownToLine className="size-4" aria-hidden />
                    Download
                  </a>
                </Button>
                <span className="spec text-[0.625rem] text-muted-foreground">
                  Redeem
                </span>
              </>
            )
          ) : null}
          {status === "processing" ? (
            <>
              <Loader2
                className="size-5 animate-spin text-primary"
                aria-hidden
              />
              <span className="text-xs text-muted-foreground">
                Preparing file
              </span>
            </>
          ) : null}
          {status === "queued" ? (
            <>
              <Clock3 className="size-5 text-muted-foreground" aria-hidden />
              <span className="text-xs text-muted-foreground">
                Waiting to start
              </span>
            </>
          ) : null}
          {status === "failed" ? (
            <Button
              variant="outline"
              size="sm"
              className="ml-auto h-9 gap-1.5 rounded-lg px-4 @lg:ml-0 @lg:w-full @lg:px-3"
              onClick={onRetry}
              disabled={pending !== null}
              data-testid="ticket-retry"
            >
              {pending === "retry" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RotateCw className="size-4" />
              )}
              Retry
            </Button>
          ) : null}
          {status === "expired" ? (
            onAnalyzeAgain ? (
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto h-9 gap-1.5 rounded-lg text-xs @lg:ml-0 @lg:w-full"
                onClick={() => onAnalyzeAgain(job.sourceUrl)}
              >
                <Link2 className="size-3.5" />
                Analyze again
              </Button>
            ) : (
              <span className="spec text-muted-foreground">Expired</span>
            )
          ) : null}
        </div>
        <span className="ticket-seam" aria-hidden />
      </motion.article>
    </div>
  );
}

/** Dashed, empty ticket outline: previews what a ticket is before any exists. */
export function GhostTicket({ className }: { className?: string }) {
  return (
    <div className="@container">
      <div
        className={cn("ticket ticket-ghost", className)}
        aria-hidden
        data-testid="ghost-ticket"
      >
        <div className="space-y-2.5 p-4">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-semibold tracking-wide text-muted-foreground">
              No. ––––
            </span>
            <span className="inline-block size-2 rounded-full border border-dashed border-muted-foreground/50" />
          </div>
          <div className="h-2.5 w-3/4 rounded-full bg-muted" />
          <div className="h-2 w-1/2 rounded-full bg-muted/80" />
        </div>
        <div className="flex items-center gap-3 px-3.5 @lg:flex-col @lg:justify-center @lg:gap-1.5 @lg:p-3 @lg:text-center">
          <ArrowDownToLine className="size-5 text-muted-foreground/50" />
          <span className="spec text-[0.625rem] text-muted-foreground">
            Stub
          </span>
        </div>
        <span className="ticket-seam" />
      </div>
    </div>
  );
}
