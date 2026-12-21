import type { CaptionFormat, DownloadKind } from "@/types/media";
import { AppError } from "@/lib/errors/app-error";
import { resolveOption } from "@/lib/media/formats";
import { getStorage } from "@/lib/storage";
import { clearJobs, createJob, deleteJob, findReusableJob, getAnalysis, type JobRow } from "./repository";

export interface CreateDownloadInput {
  ownerId: string;
  analysisId: string;
  kind: DownloadKind;
  optionId: string;
  captionFormat: CaptionFormat | null;
}

/**
 * Creates (or reuses) a download job for an option the server itself offered
 * in a stored analysis. Returns `created: false` when an equivalent job is
 * already in flight or still downloadable.
 */
export async function createDownload(input: CreateDownloadInput): Promise<{ job: JobRow; created: boolean }> {
  const analysis = await getAnalysis(input.ownerId, input.analysisId);
  if (!analysis) throw new AppError("ANALYSIS_EXPIRED", "Analyze the link again to continue.");
  if (analysis.expired) throw new AppError("ANALYSIS_EXPIRED", "This analysis is out of date. Analyze the link again.");

  const resolved = resolveOption(analysis.media, input.kind, input.optionId, input.captionFormat);
  if (!resolved) {
    throw new AppError(
      input.kind === "caption" ? "CAPTIONS_UNAVAILABLE" : "FORMAT_UNAVAILABLE",
      "That option isn't available for this video.",
    );
  }
  const captionFormat = resolved.kind === "caption" ? resolved.extension : null;
  const request = {
    ownerId: input.ownerId,
    analysisId: input.analysisId,
    media: analysis.media,
    kind: input.kind,
    optionId: input.optionId,
    captionFormat,
    formatLabel: resolved.label,
  };
  const existing = await findReusableJob(request);
  if (existing) return { job: existing, created: false };
  return { job: await createJob(request), created: true };
}

export async function removeDownload(ownerId: string, id: string): Promise<boolean> {
  const removed = await deleteJob(ownerId, id);
  if (!removed) return false;
  if (removed.fileKey) await getStorage().delete(removed.fileKey);
  return true;
}

export async function clearHistory(ownerId: string): Promise<number> {
  const keys = await clearJobs(ownerId);
  const storage = getStorage();
  await Promise.all(keys.map((k) => storage.delete(k)));
  return keys.length;
}
