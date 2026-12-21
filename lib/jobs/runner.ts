/**
 * Background job processing. Self-hosted, it runs in the dedicated worker
 * process (`npm run worker`) or inside the Next.js server via instrumentation
 * (DOWNIT_EMBEDDED_WORKER=1). On serverless hosting there is no long-lived
 * process, so lib/jobs/dispatch.ts runs each job right after the request that
 * queued it, in the same function invocation.
 */
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import type { MediaInfo } from "@/types/media";
import { getConfig } from "@/lib/config";
import { toAppError } from "@/lib/errors/app-error";
import { getAdapter, getPlatformContext } from "@/lib/platforms";
import { getStorage, type FileMeta, type FileStorage, type StoredFile } from "@/lib/storage";
import { isAllowedMime, resolveOption } from "@/lib/media/formats";
import { sanitizeFilename } from "@/lib/utils/filename";
import type { Artifact } from "@/lib/platforms/types";
import {
  claimJob,
  claimNextJob,
  expireDueJobs,
  liveFileKeys,
  markFailed,
  markReady,
  purgeOld,
  recoverStaleJobs,
  type JobRow,
} from "./repository";

type Logger = Pick<Console, "info" | "warn" | "error">;

async function storeArtifact(
  artifact: Artifact,
  storage: FileStorage,
  maxBytes: number,
  meta: FileMeta,
): Promise<StoredFile> {
  if (artifact.type === "buffer") return storage.putBuffer(artifact.data, maxBytes, meta);
  if (artifact.type === "file") return storage.adopt(artifact.path, maxBytes, meta);
  return storage.put(artifact.stream, maxBytes, meta);
}

async function discard(artifact: Artifact): Promise<void> {
  if (artifact.type === "stream") artifact.stream.destroy();
  if (artifact.type === "file") await fsp.rm(artifact.path, { force: true });
}

/** Processes one claimed job to ready or failed. Never throws. */
export async function processJob(job: JobRow, logger: Logger = console): Promise<void> {
  const config = getConfig();
  const storage = getStorage();
  try {
    const media = JSON.parse(job.media_json) as MediaInfo;
    const resolved = resolveOption(media, job.kind, job.option_id, job.caption_format);
    if (!resolved) {
      await markFailed(job.id, "FORMAT_UNAVAILABLE", "That format is no longer offered for this video.");
      return;
    }
    const ctx = { ...(await getPlatformContext()), storage };
    const artifact = await getAdapter(job.platform).produce(
      { media, kind: job.kind, optionId: job.option_id, captionFormat: job.caption_format },
      ctx,
    );
    if (!isAllowedMime(job.kind, artifact.mime)) {
      await discard(artifact);
      await markFailed(job.id, "PROCESSING_FAILED", "The source returned an unexpected file type.");
      return;
    }
    const name = sanitizeFilename(media.title, resolved.extension);
    const stored = await storeArtifact(artifact, storage, config.maxFileSizeBytes, { name, mime: artifact.mime });
    const expiresAt = Date.now() + config.fileTtlMinutes * 60_000;
    const ok = await markReady(job.id, {
      key: stored.key,
      name,
      mime: artifact.mime,
      sizeBytes: stored.sizeBytes,
      expiresAt,
    });
    // The job was removed from history while processing: drop the file.
    if (!ok) await storage.delete(stored.key);
    logger.info(`[worker] job ${job.id} ready (${stored.sizeBytes} bytes)`);
  } catch (error) {
    const appError = toAppError(error);
    if (appError.code === "INTERNAL" || appError.code === "TIMEOUT") {
      logger.error(`[worker] job ${job.id} failed`, error);
    } else {
      logger.warn(`[worker] job ${job.id} failed: ${appError.code}`);
    }
    const message = appError.code === "INTERNAL" ? "Preparing the file failed unexpectedly." : appError.message;
    await markFailed(job.id, appError.code === "INTERNAL" ? "PROCESSING_FAILED" : appError.code, message).catch(
      (e: unknown) => logger.error(`[worker] job ${job.id}: recording the failure failed`, e),
    );
  }
}

/** Claims one specific queued job and processes it. Returns false when it wasn't queued (someone else has it). */
export async function runJob(id: string, workerId: string, logger: Logger = console): Promise<boolean> {
  const job = await claimJob(id, workerId);
  if (!job) return false;
  await processJob(job, logger);
  return true;
}

/** Expiry, retention and orphan cleanup. Safe to run from several processes. */
export async function runCleanup(logger: Logger = console): Promise<void> {
  const config = getConfig();
  const storage = getStorage();
  const keys = [...(await expireDueJobs()), ...(await purgeOld(config.historyRetentionDays))];
  for (const key of keys) await storage.delete(key);
  const recovered = await recoverStaleJobs(config.jobStaleMinutes * 60_000);
  const orphans = await storage.sweepOrphans(await liveFileKeys(), 60 * 60_000);
  if (keys.length || recovered || orphans) {
    logger.info(`[worker] cleanup: ${keys.length} files expired, ${recovered} stale jobs, ${orphans} orphans`);
  }
}

export interface WorkerHandle {
  stop(): Promise<void>;
}

export function startWorker(logger: Logger = console): WorkerHandle {
  const config = getConfig();
  const workerId = `${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
  let stopping = false;
  const running = new Set<Promise<void>>();
  let lastCleanup = 0;

  async function tick() {
    if (Date.now() - lastCleanup > 60_000) {
      lastCleanup = Date.now();
      await runCleanup(logger).catch((e) => logger.error("[worker] cleanup failed", e));
    }
    while (!stopping && running.size < config.workerConcurrency) {
      const job = await claimNextJob(workerId);
      if (!job) break;
      const p = processJob(job, logger).finally(() => running.delete(p));
      running.add(p);
    }
  }

  let timer: NodeJS.Timeout | null = null;
  const loop = async () => {
    try {
      await tick();
    } catch (error) {
      logger.error("[worker] tick failed", error);
    }
    if (!stopping) timer = setTimeout(loop, config.workerPollMs);
  };
  logger.info(`[worker] ${workerId} started (concurrency ${config.workerConcurrency})`);
  void loop();

  return {
    async stop() {
      stopping = true;
      if (timer) clearTimeout(timer);
      await Promise.allSettled([...running]);
      logger.info(`[worker] ${workerId} stopped`);
    },
  };
}
