/**
 * API contract. Request schemas are enforced by route handlers; response
 * schemas are enforced by the browser client so malformed responses surface
 * as errors instead of broken UI.
 */
import { z } from "zod";
import { JOB_STATUSES, PLATFORMS } from "@/types/media";
import { MAX_URL_LENGTH } from "./url";

export const analyzeRequestSchema = z.object({
  url: z.string().trim().min(1, "Paste a video link.").max(MAX_URL_LENGTH),
});

export const createDownloadSchema = z.object({
  analysisId: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
  kind: z.enum(["video", "audio", "caption"]),
  optionId: z.string().min(1).max(80),
  captionFormat: z.enum(["srt", "vtt"]).nullable().optional(),
});

export const jobIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,40}$/);

const platform = z.enum(PLATFORMS);

export const mediaInfoSchema = z.object({
  platform,
  sourceId: z.string(),
  canonicalUrl: z.string(),
  title: z.string(),
  author: z.string().nullable(),
  authorUrl: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  durationSeconds: z.number().nullable(),
  video: z.array(
    z.object({
      id: z.string(),
      container: z.enum(["mp4", "webm"]),
      height: z.number().nullable(),
      fps: z.number().nullable(),
      hasAudio: z.boolean(),
      sizeBytes: z.number().nullable(),
      label: z.string(),
    }),
  ),
  audio: z.array(
    z.object({
      id: z.string(),
      container: z.enum(["mp3", "m4a", "webm", "original"]),
      bitrateKbps: z.number().nullable(),
      sizeBytes: z.number().nullable(),
      label: z.string(),
      transcoded: z.boolean(),
    }),
  ),
  captions: z.array(
    z.object({
      id: z.string(),
      language: z.string(),
      languageName: z.string(),
      kind: z.enum(["manual", "auto", "unknown"]),
      formats: z.array(z.enum(["srt", "vtt"])),
      downloadable: z.boolean(),
      unavailableReason: z.string().nullable(),
    }),
  ),
  limitations: z.array(
    z.object({
      scope: z.enum(["video", "audio", "caption", "general"]),
      code: z.string(),
      message: z.string(),
    }),
  ),
});

export const analysisResultSchema = z.object({
  analysisId: z.string(),
  media: mediaInfoSchema,
});

export const downloadJobSchema = z.object({
  id: z.string(),
  ticketNumber: z.number().int(),
  platform,
  kind: z.enum(["video", "audio", "caption"]),
  optionId: z.string(),
  captionFormat: z.enum(["srt", "vtt"]).nullable(),
  formatLabel: z.string(),
  title: z.string(),
  thumbnailUrl: z.string().nullable(),
  sourceUrl: z.string(),
  status: z.enum(JOB_STATUSES),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  fileName: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  expiresAt: z.string().nullable(),
  downloadUrl: z.string().nullable(),
});

export const jobResponseSchema = z.object({ job: downloadJobSchema });
export const jobListResponseSchema = z.object({ jobs: z.array(downloadJobSchema) });

export const errorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
