/**
 * Shared, client-safe domain types. Nothing in here may reference server-only
 * details such as storage keys, provider tokens or internal URLs.
 */

export const PLATFORMS = ["youtube", "facebook"] as const;
export type Platform = (typeof PLATFORMS)[number];

export type DownloadKind = "video" | "audio" | "caption";
export type CaptionFormat = "srt" | "vtt";

export interface VideoOption {
  /** Stable option id, scoped to one analysis. */
  id: string;
  container: "mp4" | "webm";
  /** Pixel height when the provider reports it; null when unknown. */
  height: number | null;
  fps: number | null;
  hasAudio: boolean;
  sizeBytes: number | null;
  label: string;
}

export interface AudioOption {
  id: string;
  container: "mp3" | "m4a" | "webm" | "original";
  bitrateKbps: number | null;
  sizeBytes: number | null;
  label: string;
  /** True when the worker must transcode (requires FFmpeg). */
  transcoded: boolean;
}

export type CaptionKind = "manual" | "auto" | "unknown";

export interface CaptionTrack {
  id: string;
  /** BCP-47-ish language code as reported by the provider. */
  language: string;
  languageName: string;
  kind: CaptionKind;
  formats: CaptionFormat[];
  /** False when the track is listed but its file cannot be retrieved. */
  downloadable: boolean;
  /** Plain-language reason shown when `downloadable` is false. */
  unavailableReason: string | null;
}

export type LimitationScope = "video" | "audio" | "caption" | "general";

export interface Limitation {
  scope: LimitationScope;
  code: string;
  message: string;
}

export interface MediaInfo {
  platform: Platform;
  sourceId: string;
  canonicalUrl: string;
  title: string;
  author: string | null;
  authorUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  video: VideoOption[];
  audio: AudioOption[];
  captions: CaptionTrack[];
  limitations: Limitation[];
}

export interface AnalysisResult {
  analysisId: string;
  media: MediaInfo;
}

export const JOB_STATUSES = [
  "queued",
  "processing",
  "ready",
  "failed",
  "expired",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export interface JobError {
  code: string;
  message: string;
}

/** Public view of a download job, as returned by the API. */
export interface DownloadJob {
  id: string;
  ticketNumber: number;
  platform: Platform;
  kind: DownloadKind;
  optionId: string;
  captionFormat: CaptionFormat | null;
  formatLabel: string;
  title: string;
  thumbnailUrl: string | null;
  sourceUrl: string;
  status: JobStatus;
  error: JobError | null;
  fileName: string | null;
  sizeBytes: number | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  /** Signed, short-lived download URL. Present only when status is "ready". */
  downloadUrl: string | null;
}
