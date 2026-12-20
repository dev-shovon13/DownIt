"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownToLine, AudioLines, Captions, CircleCheck, ExternalLink, Film, Info, Loader2, RotateCcw, RotateCw } from "lucide-react";
import { toast } from "sonner";
import type {
  AnalysisResult,
  CaptionFormat,
  DownloadJob,
  DownloadKind,
  Limitation,
  LimitationScope,
} from "@/types/media";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { PlatformIcon } from "@/components/brand/platform-icon";
import { PLATFORM_LABELS } from "@/lib/validators/url";
import { formatBytes, formatDuration } from "@/lib/utils/format";
import { effectiveStatus } from "@/lib/jobs/status";
import { useDownloads } from "@/lib/stores/downloads-store";
import { useNow } from "@/lib/hooks/use-now";
import { ApiError } from "@/lib/api/client";
import { copyFor } from "@/lib/errors/codes";
import { cn } from "@/lib/utils";

type TabValue = "video" | "audio" | "caption";

function optionKey(kind: DownloadKind, optionId: string, format?: CaptionFormat | null) {
  return `${kind}:${optionId}:${format ?? ""}`;
}

/** Jobs for this media, newest first, keyed by option. */
function useMediaJobs(canonicalUrl: string) {
  const order = useDownloads((s) => s.order);
  const jobs = useDownloads((s) => s.jobs);
  return useMemo(() => order.map((id) => jobs[id]).filter((j) => j && j.sourceUrl === canonicalUrl), [order, jobs, canonicalUrl]);
}

function Notes({ items }: { items: Limitation[] }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-1.5" data-testid="limitations">
      {items.map((l) => (
        <li key={`${l.scope}-${l.code}`} className="flex items-start gap-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{l.message}</span>
        </li>
      ))}
    </ul>
  );
}

function EmptyTab({ title, notes, icon: Icon }: { title: string; notes: Limitation[]; icon: typeof Film }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-hairline px-4 py-6 sm:px-5" data-testid="tab-empty">
      <span className="flex size-9 items-center justify-center rounded-lg bg-muted">
        <Icon className="size-[1.125rem] text-muted-foreground" aria-hidden />
      </span>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">{title}</p>
        {notes.length ? <Notes items={notes} /> : null}
      </div>
    </div>
  );
}

type ActionState = "idle" | "processing" | "ready" | "saved" | "failed";

/**
 * Each state's content slides in when the button changes state. Saved also gets a
 * small settle, so the moment the file starts saving reads at a glance.
 * `animate` is false until the button first changes, so a list of formats
 * doesn't animate in all at once.
 */
function StateSwap({ state, animate, children }: { state: ActionState; animate: boolean; children: React.ReactNode }) {
  return (
    <motion.span
      key={state}
      className="inline-flex items-center gap-1.5"
      initial={animate ? { opacity: 0, y: state === "saved" ? -5 : 5, scale: state === "saved" ? 0.92 : 1 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={state === "saved" ? { type: "spring", stiffness: 520, damping: 26 } : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.span>
  );
}

/**
 * One button per format that carries the whole download: Download → Processing
 * (spinner, while the server prepares the file) → the file saves by itself.
 * Once ready, the same button saves the file again until it expires.
 */
function ActionButton({
  job,
  pending,
  onStart,
  label = "Download",
  disabled,
  testId,
  srLabel,
}: {
  job: DownloadJob | undefined;
  pending: boolean;
  onStart: () => void;
  label?: string;
  disabled?: boolean;
  testId?: string;
  srLabel: string;
}) {
  const now = useNow();
  const savedAt = useDownloads((s) => (job ? s.saved[job.id] : undefined));
  const markSaved = useDownloads((s) => s.markSaved);
  const status = job ? effectiveStatus(job.status, job.expiresAt, now) : null;
  const state: ActionState =
    status === "ready" && job?.downloadUrl
      ? savedAt
        ? "saved"
        : "ready"
      : pending || status === "queued" || status === "processing"
        ? "processing"
        : status === "failed"
          ? "failed"
          : "idle";
  // Kept here, not in StateSwap: switching between <button> and <a> remounts the content.
  const [initialState] = useState(state);
  const [changed, setChanged] = useState(false);
  if (!changed && state !== initialState) setChanged(true);
  // Phones: compact (32px, small text) with an invisible 44px-tall tap area; desktop: full size.
  const base =
    "relative h-8 gap-1 rounded-lg px-2.5 text-xs after:absolute after:inset-x-0 after:-inset-y-1.5 sm:h-9 sm:min-w-28 sm:gap-1.5 sm:px-3 sm:text-sm sm:after:hidden [&_svg]:size-3.5 sm:[&_svg]:size-4";
  // Spoken names include the visible text, so SRT and VTT buttons are told apart.
  const what = label === "Download" ? srLabel : `${label} ${srLabel}`;
  if ((state === "ready" || state === "saved") && job?.downloadUrl) {
    const saved = state === "saved";
    return (
      <Button
        asChild
        size="sm"
        variant={saved ? "outline" : "default"}
        className={cn(base, !saved && "font-semibold")}
        data-testid={testId ? `${testId}-ready` : undefined}
        data-state={state}
      >
        <a
          href={job.downloadUrl}
          download={job.fileName ?? undefined}
          aria-label={saved ? `Download again: ${what}` : `Download ${what}`}
          onClick={() => markSaved(job.id)}
        >
          <StateSwap state={state} animate={changed}>
            {saved ? <RotateCcw className="size-4" aria-hidden /> : <ArrowDownToLine className="size-4" aria-hidden />}
            {saved && label === "Download" ? "Download again" : label}
          </StateSwap>
        </a>
      </Button>
    );
  }
  if (state === "processing") {
    return (
      <Button
        size="sm"
        variant="secondary"
        aria-disabled
        aria-busy
        className={cn(base, "pointer-events-none text-primary")}
        aria-label={`${what}: processing`}
        data-testid={testId}
        data-state="processing"
      >
        <StateSwap state="processing" animate={changed}>
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Processing
        </StateSwap>
      </Button>
    );
  }
  const failed = state === "failed";
  return (
    <Button
      size="sm"
      variant="outline"
      className={base}
      onClick={onStart}
      disabled={disabled}
      aria-label={`${failed ? "Try again:" : "Download"} ${what}`}
      data-testid={testId}
      data-state={failed ? "failed" : "idle"}
    >
      <StateSwap state={state} animate={changed}>
        {failed ? <RotateCw className="size-4" aria-hidden /> : <ArrowDownToLine className="size-4" aria-hidden />}
        {failed ? "Try again" : label}
      </StateSwap>
    </Button>
  );
}

function PanelMotion({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}>
      {children}
    </motion.div>
  );
}

/** "✓ Downloaded" under a format once this browser has saved its file. */
function SavedNote({ show, children = "Downloaded" }: { show: boolean; children?: React.ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.p
          key="saved"
          initial={{ opacity: 0, y: -3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-success"
          data-testid="saved-note"
        >
          <CircleCheck className="size-3.5" aria-hidden />
          {children}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

/** Column heads for the format table (visual only: each row names itself). */
function OptionHead({ first }: { first: string }) {
  return (
    <div
      aria-hidden
      className="spec hidden grid-cols-[minmax(0,1fr)_5.5rem_9rem] items-center gap-3 border-b border-border/70 pb-2 text-muted-foreground sm:grid"
    >
      <span>{first}</span>
      <span className="text-right">Size</span>
      <span />
    </div>
  );
}

function OptionRow({
  title,
  details,
  size,
  saved = false,
  children,
}: {
  title: string;
  details: (string | null)[];
  size: string | null;
  saved?: boolean;
  children: React.ReactNode;
}) {
  const shown = details.filter(Boolean) as string[];
  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_5.5rem_9rem] sm:first:pt-3"
      data-testid="option-row"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="spec mt-1 text-muted-foreground">
          {shown.join(" · ")}
          {/* Phones have no size column: the size joins the details. */}
          {size ? <span className="sm:hidden">{shown.length ? " · " : ""}{size}</span> : null}
        </p>
        <SavedNote show={saved} />
      </div>
      <span className="spec hidden text-right text-muted-foreground tabular-nums sm:block" title={size ? undefined : "Known once the file is prepared"}>
        {size ?? "—"}
      </span>
      <div className="flex justify-end">{children}</div>
    </li>
  );
}

export function MediaResult({ result, onAnalyzeAgain }: { result: AnalysisResult; onAnalyzeAgain?: (url: string) => void }) {
  const { media, analysisId } = result;
  const [tab, setTab] = useState<TabValue>(media.video.length || !media.captions.length ? "video" : "caption");
  const [pending, setPending] = useState<string | null>(null);
  const start = useDownloads((s) => s.start);
  const jobs = useMediaJobs(media.canonicalUrl);
  const savedIds = useDownloads((s) => s.saved);
  const now = useNow();

  const latestByOption = useMemo(() => {
    const map = new Map<string, DownloadJob>();
    for (const j of jobs) {
      const key = optionKey(j.kind, j.optionId, j.captionFormat);
      if (!map.has(key)) map.set(key, j);
    }
    return map;
  }, [jobs]);

  const notes = (scope: LimitationScope) => media.limitations.filter((l) => l.scope === scope);
  const duration = formatDuration(media.durationSeconds);

  async function prepare(kind: DownloadKind, optionId: string, captionFormat: CaptionFormat | null = null) {
    const key = optionKey(kind, optionId, captionFormat);
    setPending(key);
    try {
      await start({ analysisId, kind, optionId, captionFormat });
    } catch (error) {
      const err = error instanceof ApiError ? error : null;
      const copy = copyFor(err?.code ?? "INTERNAL");
      toast.error(copy.title, { description: err?.message ?? copy.hint });
      if (err?.code === "ANALYSIS_EXPIRED") onAnalyzeAgain?.(media.canonicalUrl);
    } finally {
      setPending(null);
    }
  }

  const jobFor = (kind: DownloadKind, optionId: string, format: CaptionFormat | null = null) =>
    latestByOption.get(optionKey(kind, optionId, format));
  // Saved in this browser and still available (an expired file goes back to plain Download).
  const isSaved = (job: DownloadJob | undefined) =>
    Boolean(job && savedIds[job.id] && effectiveStatus(job.status, job.expiresAt, now) === "ready");

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      aria-labelledby="media-title"
      className="overflow-hidden rounded-2xl border bg-card shadow-raised"
      data-testid="media-result"
    >
      {/* Desktop: details on the left, formats beside them, so the choice sits in the first view. */}
      <div className="lg:grid lg:grid-cols-[19rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:gap-5 sm:p-5 lg:flex-col lg:gap-4 lg:border-r lg:border-border/70 lg:p-5">
        <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-muted sm:w-60 lg:w-full">
          {media.thumbnailUrl ? (
            // Plain <img>: thumbnails load straight from the platform CDN without a server-side fetch.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={media.thumbnailUrl}
              alt=""
              width={480}
              height={270}
              decoding="async"
              referrerPolicy="no-referrer"
              className="size-full object-cover"
              data-testid="media-thumbnail"
            />
          ) : (
            <div className="flex size-full items-center justify-center">
              <Film className="size-6 text-muted-foreground" aria-hidden />
            </div>
          )}
          {duration ? (
            <span className="absolute right-1.5 bottom-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium text-white tabular-nums">
              {duration}
            </span>
          ) : null}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 id="media-title" className="line-clamp-2 text-lg leading-snug font-semibold tracking-[-0.015em]" data-testid="media-title">
            {media.title}
          </h2>
          {media.author ? (
            <p className="text-sm text-muted-foreground" data-testid="media-author">
              {media.authorUrl ? (
                <a href={media.authorUrl} target="_blank" rel="noopener noreferrer" className="hover:text-foreground hover:underline">
                  {media.author}
                </a>
              ) : (
                media.author
              )}
            </p>
          ) : null}
          <p className="spec flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <PlatformIcon platform={media.platform} className="size-3.5" />
              {PLATFORM_LABELS[media.platform]}
            </span>
            {duration ? (
              <>
                <span aria-hidden>·</span>
                <span>{duration}</span>
              </>
            ) : null}
            <span aria-hidden>·</span>
            <a
              href={media.canonicalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              Open original <ExternalLink className="size-3" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </p>
          {notes("general").length ? (
            <div className="pt-1">
              <Notes items={notes("general")} />
            </div>
          ) : null}
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabValue)} className="min-w-0 gap-0">
        <div className="border-t border-border/70 px-4 pt-3 sm:px-5 lg:border-t-0 lg:pt-5">
          <TabsList className="grid h-12! w-full grid-cols-3 sm:inline-flex sm:h-10! sm:w-auto" aria-label="Download type">
            <TabsTrigger value="video" className="gap-1.5 px-3" data-testid="tab-video">
              <Film aria-hidden /> Video <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">{media.video.length}</span>
            </TabsTrigger>
            <TabsTrigger value="audio" className="gap-1.5 px-3" data-testid="tab-audio">
              <AudioLines aria-hidden /> Audio <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">{media.audio.length}</span>
            </TabsTrigger>
            <TabsTrigger value="caption" className="gap-1.5 px-3" data-testid="tab-captions">
              <Captions aria-hidden /> Captions <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">{media.captions.length}</span>
            </TabsTrigger>
          </TabsList>
        </div>

            <TabsContent value="video" className="p-4 sm:p-5" data-testid="panel-video">
              <PanelMotion>
              {media.video.length ? (
                <div className="space-y-4">
                  <div>
                  <OptionHead first="Quality" />
                  <ul className="divide-y divide-border/70">
                    {media.video.map((o) => (
                      <OptionRow
                        key={o.id}
                        title={o.label}
                        details={[o.hasAudio ? "With audio" : "Video only"]}
                        size={formatBytes(o.sizeBytes)}
                        saved={isSaved(jobFor("video", o.id))}
                      >
                        <ActionButton
                          job={jobFor("video", o.id)}
                          pending={pending === optionKey("video", o.id)}
                          onStart={() => prepare("video", o.id)}
                          srLabel={o.label}
                          testId="prepare-video"
                        />
                      </OptionRow>
                    ))}
                  </ul>
                  </div>
                  <Notes items={notes("video")} />
                </div>
              ) : (
                <EmptyTab title="Video files aren't available" notes={notes("video")} icon={Film} />
              )}
              </PanelMotion>
            </TabsContent>

            <TabsContent value="audio" className="p-4 sm:p-5" data-testid="panel-audio">
              <PanelMotion>
              {media.audio.length ? (
                <div className="space-y-4">
                  <div>
                  <OptionHead first="Format" />
                  <ul className="divide-y divide-border/70">
                    {media.audio.map((o) => (
                      <OptionRow
                        key={o.id}
                        title={o.label}
                        details={[o.transcoded ? "Converted from source" : "Original stream"]}
                        size={formatBytes(o.sizeBytes)}
                        saved={isSaved(jobFor("audio", o.id))}
                      >
                        <ActionButton
                          job={jobFor("audio", o.id)}
                          pending={pending === optionKey("audio", o.id)}
                          onStart={() => prepare("audio", o.id)}
                          srLabel={o.label}
                          testId="prepare-audio"
                        />
                      </OptionRow>
                    ))}
                  </ul>
                  </div>
                  <Notes items={notes("audio")} />
                </div>
              ) : (
                <EmptyTab title="Audio files aren't available" notes={notes("audio")} icon={AudioLines} />
              )}
              </PanelMotion>
            </TabsContent>

            <TabsContent value="caption" className="p-4 sm:p-5" data-testid="panel-captions">
              <PanelMotion>
              {media.captions.length ? (
                <div className="space-y-4">
                  <ul className="divide-y divide-border/70">
                    {media.captions.map((t) => {
                      const kindLabel = t.kind === "manual" ? "Created by uploader" : t.kind === "auto" ? "Auto-generated" : "Source unknown";
                      const savedFormats = t.formats.filter((f) => isSaved(jobFor("caption", t.id, f))).map((f) => f.toUpperCase());
                      return (
                        <li key={t.id} className="flex flex-col gap-2.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between" data-testid="caption-row">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{t.languageName}</p>
                            <p className="spec mt-1 text-muted-foreground">
                              <span className={cn(t.kind === "manual" && "text-foreground/80")}>{kindLabel}</span>
                              {" · "}
                              {t.formats.map((f) => f.toUpperCase()).join(" / ")}
                            </p>
                            {!t.downloadable && t.unavailableReason ? (
                              <p className="mt-1.5 max-w-prose text-[0.8125rem] leading-relaxed text-muted-foreground">{t.unavailableReason}</p>
                            ) : null}
                            <SavedNote show={savedFormats.length > 0}>{savedFormats.join(" and ")} downloaded</SavedNote>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {t.formats.map((f) => (
                              <ActionButton
                                key={f}
                                job={jobFor("caption", t.id, f)}
                                pending={pending === optionKey("caption", t.id, f)}
                                onStart={() => prepare("caption", t.id, f)}
                                label={f.toUpperCase()}
                                srLabel={`${t.languageName} captions`}
                                disabled={!t.downloadable}
                                testId={`prepare-caption-${f}`}
                              />
                            ))}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <Notes items={notes("caption")} />
                </div>
              ) : (
                <EmptyTab title="No captions available for this video" notes={notes("caption")} icon={Captions} />
              )}
              </PanelMotion>
            </TabsContent>
      </Tabs>
      </div>
    </motion.section>
  );
}
