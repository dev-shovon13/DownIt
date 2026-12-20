/**
 * Media processor slot: the source of video/audio files a platform's official
 * API doesn't provide. Two implementations:
 *  - HttpMediaProcessor: an operator-provided service (MEDIA_PROCESSOR_URL),
 *    for example a licensed content API. Takes precedence when configured.
 *  - YtDlpProcessor (lib/media/ytdlp.ts): local yt-dlp extraction, used when
 *    the binary is found and YTDLP_ENABLED isn't "0".
 * With neither, the slot stays empty and the UI explains the limitation.
 *
 * Contract (see README › "Authorized media processor"):
 *   POST {base}/v1/formats  {platform, sourceId, url}            → { video: [...], audio: [...] }
 *   POST {base}/v1/files    {platform, sourceId, url, formatId}  → binary body + Content-Type
 */
import { Readable } from "node:stream";
import { z } from "zod";
import type { AudioOption, CaptionFormat, CaptionTrack, DownloadKind, Limitation, Platform, VideoOption } from "@/types/media";
import { getConfig } from "@/lib/config";
import { AppError } from "@/lib/errors/app-error";
import { baseMime } from "./formats";
import { videoLabel } from "./formats";

export interface ProcessorInput {
  platform: Platform;
  sourceId: string;
  url: string;
}

export interface ProcessorFormats {
  video: VideoOption[];
  audio: AudioOption[];
  /** Caption tracks the processor can deliver itself, when it supports them. */
  captions?: CaptionTrack[];
  /** Extra details the processor learned while listing formats. */
  durationSeconds?: number | null;
  /** Why some formats the source has aren't offered (shown in the UI). */
  limitations?: Limitation[];
  /**
   * The video's own details, for platforms where the processor is the only
   * source of metadata (Facebook without a Graph API token).
   */
  details?: { sourceId: string; title: string | null; author: string | null; thumbnailUrl: string | null };
}

export interface ProcessorFetchInput extends ProcessorInput {
  formatId: string;
  kind: DownloadKind;
  /** The container the option was listed with. */
  container?: VideoOption["container"] | AudioOption["container"];
  captionFormat?: CaptionFormat | null;
  /** Creates a server-owned scratch path (storage.scratchPath) for file output. */
  scratchPath: (extension: string) => string;
  /** Hard cap for the produced file. */
  maxBytes: number;
}

export type ProcessorFile =
  | { type: "stream"; stream: Readable; mime: string; sizeBytes: number | null }
  /** A scratch file created through `scratchPath`; the runner adopts it into storage. */
  | { type: "file"; path: string; mime: string }
  | { type: "buffer"; data: Buffer; mime: string };

export interface MediaProcessor {
  readonly name: string;
  discoverFormats(input: ProcessorInput): Promise<ProcessorFormats>;
  fetch(input: ProcessorFetchInput): Promise<ProcessorFile>;
}

const formatsSchema = z.object({
  video: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        container: z.enum(["mp4", "webm"]),
        height: z.number().int().positive().nullable().optional(),
        fps: z.number().positive().nullable().optional(),
        hasAudio: z.boolean().optional(),
        sizeBytes: z.number().int().nonnegative().nullable().optional(),
      }),
    )
    .max(50)
    .default([]),
  audio: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        container: z.enum(["mp3", "m4a", "webm"]),
        bitrateKbps: z.number().positive().nullable().optional(),
        sizeBytes: z.number().int().nonnegative().nullable().optional(),
      }),
    )
    .max(50)
    .default([]),
});

export class HttpMediaProcessor implements MediaProcessor {
  readonly name = "http";

  constructor(
    private readonly baseUrl: string,
    private readonly token: string | null,
    private readonly timeoutMs: number,
    private readonly downloadTimeoutMs: number,
  ) {}

  private headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
    };
  }

  async discoverFormats(input: ProcessorInput) {
    let res: Response;
    try {
      res = await fetch(new URL("v1/formats", this.baseUrl.replace(/\/?$/, "/")), {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: "error",
      });
    } catch (error) {
      throw new AppError("PROVIDER_ERROR", "The media processor could not be reached.", { cause: error });
    }
    if (!res.ok) throw new AppError("PROVIDER_ERROR", "The media processor rejected the request.");
    const parsed = formatsSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new AppError("PROVIDER_ERROR", "The media processor returned invalid data.");
    return {
      video: parsed.data.video.map((v) => {
        const base = {
          container: v.container,
          height: v.height ?? null,
          fps: v.fps ?? null,
        };
        return {
          id: `p:${v.id}`,
          ...base,
          hasAudio: v.hasAudio ?? true,
          sizeBytes: v.sizeBytes ?? null,
          label: videoLabel(base),
        };
      }),
      audio: parsed.data.audio.map((a) => ({
        id: `p:${a.id}`,
        container: a.container,
        bitrateKbps: a.bitrateKbps ?? null,
        sizeBytes: a.sizeBytes ?? null,
        label: `${a.container.toUpperCase()}${a.bitrateKbps ? ` · ${Math.round(a.bitrateKbps)} kbps` : ""}`,
        transcoded: false,
      })),
    };
  }

  async fetch(input: ProcessorFetchInput): Promise<ProcessorFile> {
    const formatId = input.formatId.replace(/^p:/, "");
    let res: Response;
    try {
      res = await fetch(new URL("v1/files", this.baseUrl.replace(/\/?$/, "/")), {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ platform: input.platform, sourceId: input.sourceId, url: input.url, formatId }),
        signal: AbortSignal.timeout(this.downloadTimeoutMs),
        redirect: "error",
      });
    } catch (error) {
      throw new AppError("PROVIDER_ERROR", "The media processor could not be reached.", { cause: error });
    }
    if (!res.ok || !res.body) {
      throw new AppError("PROCESSING_FAILED", "The media processor could not produce this file.");
    }
    const length = Number(res.headers.get("content-length"));
    return {
      type: "stream",
      stream: Readable.fromWeb(res.body as import("node:stream/web").ReadableStream),
      mime: baseMime(res.headers.get("content-type")),
      sizeBytes: Number.isFinite(length) && length > 0 ? length : null,
    };
  }
}

let override: MediaProcessor | null | undefined;

export function getMediaProcessor(): MediaProcessor | null {
  if (override !== undefined) return override;
  const c = getConfig();
  if (!c.mediaProcessorUrl) return null;
  return new HttpMediaProcessor(c.mediaProcessorUrl, c.mediaProcessorToken, c.requestTimeoutMs * 3, c.downloadTimeoutMs);
}

/**
 * The processor to use: a test override, else the configured HTTP service,
 * else local yt-dlp when available, else none.
 */
export async function resolveMediaProcessor(ffmpeg: string | null): Promise<MediaProcessor | null> {
  if (override !== undefined) return override;
  const http = getMediaProcessor();
  if (http) return http;
  const { getYtDlpProcessor } = await import("./ytdlp");
  return getYtDlpProcessor(ffmpeg);
}

export function setMediaProcessorForTests(p: MediaProcessor | null | undefined): void {
  override = p;
}
