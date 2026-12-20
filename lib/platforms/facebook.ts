/**
 * Facebook integration. Two routes:
 *  - Graph API, when FACEBOOK_ACCESS_TOKEN is set: videos the token may read
 *    (for example, videos on a Page you manage).
 *  - Otherwise the media processor (local yt-dlp): public videos only,
 *    anonymously, the way a signed-out browser sees them.
 * Private or permission-restricted videos are reported, never worked around.
 */
import fsp from "node:fs/promises";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import type { CaptionTrack, Limitation, MediaInfo } from "@/types/media";
import { parseMediaUrl, type MediaRef } from "@/lib/validators/url";
import { AppError } from "@/lib/errors/app-error";
import { safeFetchJson, safeFetchText, safeRequest, assertSafeUrl } from "@/lib/security/safe-fetch";
import { sizeLimiter } from "@/lib/storage";
import { convertCaptions } from "@/lib/media/captions";
import { AUDIO_PRESETS, MIME_BY_EXTENSION, isAllowedMime, sortCaptionTracks, transcodedAudioOptions } from "@/lib/media/formats";
import { audioArgs, runFfmpeg } from "@/lib/media/ffmpeg";
import { languageName } from "./youtube";
import type { ProcessorFile } from "@/lib/media/processor";
import type { Artifact, PlatformAdapter, PlatformContext, ProduceContext, ProduceRequest } from "./types";

const GRAPH_HOSTS = ["graph.facebook.com"];
const SHORT_LINK_HOSTS = ["fb.watch", "www.fb.watch", ".facebook.com"];
/** Hosts Facebook serves video and caption files from. */
const CDN_HOSTS = [".fbcdn.net", ".facebook.com"];

interface GraphError {
  error?: { code?: number; error_subcode?: number; message?: string };
}

interface GraphVideo extends GraphError {
  id?: string;
  title?: string;
  description?: string;
  length?: number;
  picture?: string;
  permalink_url?: string;
  source?: string;
  from?: { name?: string; id?: string };
}

interface GraphCaption {
  locale?: string;
  locale_name?: string;
  is_auto_generated?: boolean;
  uri?: string;
}

/** Maps Graph API error codes to user-facing errors. */
export function graphError(body: GraphError | null, httpStatus: number): AppError {
  const code = body?.error?.code;
  if (code === 190 || code === 102) {
    return new AppError("PROVIDER_NOT_CONFIGURED", "The server's Facebook access token is invalid or expired.");
  }
  if (code === 4 || code === 17 || code === 32 || code === 613) {
    return new AppError("RATE_LIMITED", "Facebook is rate-limiting requests. Try again later.", {
      retryAfterSeconds: 60,
    });
  }
  if (code === 10 || (code !== undefined && code >= 200 && code < 300)) {
    return new AppError("RESTRICTED", "The connected Facebook account isn't permitted to access this video.");
  }
  if (code === 100 || code === 803 || httpStatus === 404) {
    return new AppError(
      "NOT_FOUND",
      "This video doesn't exist, is private, or isn't visible to the connected Facebook account.",
    );
  }
  return new AppError("PROVIDER_ERROR", "Facebook didn't return details for this video.");
}

function graphUrl(ctx: PlatformContext, path: string, params: Record<string, string>): string {
  const url = new URL(`https://graph.facebook.com/${ctx.config.facebookGraphVersion}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("access_token", ctx.config.facebookAccessToken ?? "");
  return url.toString();
}

function requireToken(ctx: PlatformContext): void {
  if (!ctx.config.facebookAccessToken) {
    throw new AppError(
      "PROVIDER_NOT_CONFIGURED",
      "Facebook downloads aren't enabled on this server: it needs yt-dlp installed, or a Graph API access token.",
    );
  }
}

function toArtifact(file: ProcessorFile): Artifact {
  if (file.type === "stream") return { type: "stream", stream: file.stream, mime: file.mime };
  if (file.type === "file") return { type: "file", path: file.path, mime: file.mime };
  return { type: "buffer", data: file.data, mime: file.mime };
}

/** Public videos through the media processor, when no Graph API token is configured. */
async function analyzeWithProcessor(ref: Extract<MediaRef, { platform: "facebook" }>, ctx: PlatformContext): Promise<MediaInfo> {
  const processor = ctx.processor!;
  const found = await processor.discoverFormats({ platform: "facebook", sourceId: ref.videoId ?? "", url: ref.canonicalUrl });
  const details = found.details;
  if (!details?.sourceId) throw new AppError("PROVIDER_ERROR", "Facebook didn't return details for this video.");

  const limitations: Limitation[] = [...(found.limitations ?? [])];
  if (!found.video.length) {
    limitations.push({ scope: "video", code: "NO_FORMATS", message: "Facebook didn't offer a downloadable file for this video." });
  }
  if (!found.audio.length) {
    limitations.push({ scope: "audio", code: "NO_FORMATS", message: "Facebook didn't offer a separate audio track for this video." });
  }
  const captions = sortCaptionTracks(found.captions ?? []);
  if (!captions.length) {
    limitations.push({ scope: "caption", code: "CAPTIONS_NOT_LISTED", message: "Facebook didn't return caption tracks for this video." });
  }
  const reel = ref.kind === "reel" || ref.canonicalUrl.includes("/share/r/");
  const id = details.sourceId;
  return {
    platform: "facebook",
    sourceId: id,
    canonicalUrl: /^\d+$/.test(id)
      ? reel
        ? `https://www.facebook.com/reel/${id}`
        : `https://www.facebook.com/watch/?v=${id}`
      : ref.canonicalUrl,
    title: details.title ?? "Facebook video",
    author: details.author,
    authorUrl: null,
    thumbnailUrl: details.thumbnailUrl,
    durationSeconds: found.durationSeconds ?? null,
    video: found.video,
    audio: found.audio,
    captions,
    limitations,
  };
}

/** Follows fb.watch / share links (allowlisted hosts only) to a numeric video id. */
export async function resolveShortLink(url: string, timeoutMs: number): Promise<string> {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const res = await safeRequest(current, {
      allowedHosts: SHORT_LINK_HOSTS,
      method: "GET",
      followRedirects: false,
      timeoutMs,
    });
    res.body.resume();
    const location = res.headers.location;
    if (!location || res.status < 300 || res.status >= 400) break;
    const next = new URL(location, current).toString();
    const parsed = parseMediaUrl(next);
    if (parsed.ok && parsed.ref.platform === "facebook" && parsed.ref.videoId) return parsed.ref.videoId;
    current = assertSafeUrl(next, SHORT_LINK_HOSTS).toString();
  }
  throw new AppError(
    "UNSUPPORTED_URL",
    "This short link couldn't be resolved. Open it in your browser and copy the full video link.",
  );
}

export function mapFacebookCaptions(items: GraphCaption[]): CaptionTrack[] {
  return sortCaptionTracks(
    items
      .filter((c) => c.locale)
      .map((c) => {
        const code = c.locale!.replace("_", "-");
        return {
          id: c.locale!,
          language: code,
          languageName: c.locale_name || languageName(code),
          kind: c.is_auto_generated === true ? "auto" : c.is_auto_generated === false ? "manual" : "unknown",
          formats: ["srt", "vtt"],
          downloadable: Boolean(c.uri),
          unavailableReason: c.uri ? null : "Facebook lists this track but doesn't provide its file.",
        } satisfies CaptionTrack;
      }),
  );
}

async function fetchVideo(ctx: PlatformContext, id: string, fields: string): Promise<GraphVideo> {
  const res = await safeFetchJson<GraphVideo>(graphUrl(ctx, id, { fields }), {
    allowedHosts: GRAPH_HOSTS,
    timeoutMs: ctx.config.requestTimeoutMs,
  });
  if (res.status !== 200 || !res.data || res.data.error) throw graphError(res.data, res.status);
  return res.data;
}

async function fetchCaptions(ctx: PlatformContext, id: string): Promise<GraphCaption[] | null> {
  try {
    const res = await safeFetchJson<{ data?: GraphCaption[] } & GraphError>(
      graphUrl(ctx, `${id}/captions`, { fields: "locale,locale_name,is_auto_generated,uri" }),
      { allowedHosts: GRAPH_HOSTS, timeoutMs: ctx.config.requestTimeoutMs },
    );
    if (res.status !== 200 || !res.data || res.data.error) return null;
    return res.data.data ?? [];
  } catch {
    return null;
  }
}

async function analyze(ref: MediaRef, ctx: PlatformContext): Promise<MediaInfo> {
  if (ref.platform !== "facebook") throw new AppError("UNSUPPORTED_PLATFORM", "Wrong adapter.");
  if (!ctx.config.facebookAccessToken && ctx.processor) return analyzeWithProcessor(ref, ctx);
  requireToken(ctx);
  const videoId = ref.videoId ?? (await resolveShortLink(ref.canonicalUrl, ctx.config.requestTimeoutMs));

  const [data, captionItems] = await Promise.all([
    fetchVideo(ctx, videoId, "id,title,description,length,picture,permalink_url,source,from{name}"),
    fetchCaptions(ctx, videoId),
  ]);

  const limitations: Limitation[] = [];
  const hasSource = Boolean(data.source);
  const video: MediaInfo["video"] = hasSource
    ? [{ id: "source", container: "mp4", height: null, fps: null, hasAudio: true, sizeBytes: null, label: "MP4 · Source quality" }]
    : [];
  if (!hasSource) {
    limitations.push({
      scope: "video",
      code: "SOURCE_NOT_RELEASED",
      message: "Facebook didn't release a file for this video to the connected account.",
    });
  }

  let audio: MediaInfo["audio"] = [];
  if (hasSource && ctx.ffmpeg) audio = transcodedAudioOptions();
  else if (hasSource) {
    limitations.push({
      scope: "audio",
      code: "FFMPEG_MISSING",
      message: "Audio-only files need FFmpeg on the server, which isn't installed.",
    });
  } else {
    limitations.push({
      scope: "audio",
      code: "SOURCE_NOT_RELEASED",
      message: "Audio can't be extracted because Facebook didn't release the video file.",
    });
  }

  if (captionItems === null) {
    limitations.push({
      scope: "caption",
      code: "CAPTIONS_NOT_LISTED",
      message: "Facebook didn't return caption tracks for this video.",
    });
  }

  const permalink = data.permalink_url
    ? new URL(data.permalink_url, "https://www.facebook.com").toString()
    : `https://www.facebook.com/watch/?v=${videoId}`;
  const title =
    data.title?.trim() ||
    data.description?.split("\n")[0]?.trim().slice(0, 140) ||
    "Facebook video";

  return {
    platform: "facebook",
    sourceId: videoId,
    canonicalUrl: permalink,
    title,
    author: data.from?.name ?? null,
    authorUrl: null,
    thumbnailUrl: data.picture ?? null,
    durationSeconds: typeof data.length === "number" ? Math.round(data.length) : null,
    video,
    audio,
    captions: mapFacebookCaptions(captionItems ?? []),
    limitations,
  };
}

async function openSource(ctx: ProduceContext, sourceId: string) {
  const data = await fetchVideo(ctx, sourceId, "source");
  if (!data.source) {
    throw new AppError("FORMAT_UNAVAILABLE", "Facebook no longer releases a file for this video.");
  }
  const res = await safeRequest(data.source, {
    allowedHosts: CDN_HOSTS,
    timeoutMs: ctx.config.downloadTimeoutMs,
  });
  if (res.status !== 200) {
    res.body.resume();
    throw new AppError("PROVIDER_ERROR", "Facebook's file server didn't return the video.");
  }
  const length = Number(res.headers["content-length"]);
  if (Number.isFinite(length) && length > ctx.config.maxFileSizeBytes) {
    res.body.destroy();
    throw new AppError("FILE_TOO_LARGE", "This video is larger than the server allows.");
  }
  return res;
}

async function produce(req: ProduceRequest, ctx: ProduceContext): Promise<Artifact> {
  const id = req.media.sourceId;
  // Options listed by the media processor ("y:…" ids) are produced by it too.
  if (req.optionId.startsWith("y:")) {
    if (!ctx.processor) throw new AppError("FORMAT_UNAVAILABLE", "Facebook downloads aren't enabled on this server.");
    const option =
      req.kind === "video"
        ? req.media.video.find((o) => o.id === req.optionId)
        : req.kind === "audio"
          ? req.media.audio.find((o) => o.id === req.optionId)
          : undefined;
    return toArtifact(
      await ctx.processor.fetch({
        platform: "facebook",
        sourceId: id,
        url: req.media.canonicalUrl,
        formatId: req.optionId,
        kind: req.kind,
        container: option?.container,
        captionFormat: req.captionFormat,
        scratchPath: (ext) => ctx.storage.scratchPath(ext),
        maxBytes: ctx.config.maxFileSizeBytes,
      }),
    );
  }
  requireToken(ctx);

  if (req.kind === "caption") {
    const items = await fetchCaptions(ctx, id);
    const track = items?.find((c) => c.locale === req.optionId);
    if (!track?.uri) throw new AppError("CAPTIONS_UNAVAILABLE", "This caption track is no longer available.");
    const res = await safeFetchText(track.uri, {
      allowedHosts: CDN_HOSTS,
      timeoutMs: ctx.config.requestTimeoutMs * 3,
      maxBytes: 10 * 1024 * 1024,
    });
    if (res.status !== 200) throw new AppError("PROVIDER_ERROR", "Facebook didn't return the caption file.");
    const format = req.captionFormat ?? "srt";
    let text: string;
    try {
      text = convertCaptions(res.text, format);
    } catch {
      throw new AppError("PROCESSING_FAILED", "Facebook returned captions in an unexpected format.");
    }
    return { type: "buffer", data: Buffer.from(text, "utf8"), mime: MIME_BY_EXTENSION[format] };
  }

  if (req.kind === "video") {
    const res = await openSource(ctx, id);
    const mime = String(res.headers["content-type"] ?? "");
    if (!isAllowedMime("video", mime)) {
      res.body.destroy();
      throw new AppError("PROCESSING_FAILED", "Facebook returned something that isn't a video file.");
    }
    return { type: "stream", stream: res.body, mime: "video/mp4" };
  }

  // Audio: download the source to scratch space, then transcode with FFmpeg.
  const preset = AUDIO_PRESETS.find((p) => p.id === req.optionId);
  if (!preset) throw new AppError("FORMAT_UNAVAILABLE", "That audio format isn't available.");
  if (!ctx.ffmpeg) throw new AppError("FORMAT_UNAVAILABLE", "Audio extraction needs FFmpeg on the server.");

  const input = ctx.storage.scratchPath("mp4");
  const output = ctx.storage.scratchPath(preset.container);
  try {
    const res = await openSource(ctx, id);
    if (!isAllowedMime("video", String(res.headers["content-type"] ?? ""))) {
      res.body.destroy();
      throw new AppError("PROCESSING_FAILED", "Facebook returned something that isn't a video file.");
    }
    await pipeline(res.body, sizeLimiter(ctx.config.maxFileSizeBytes), fs.createWriteStream(input));
    await runFfmpeg(ctx.ffmpeg, audioArgs(input, output, preset.container, preset.bitrateKbps), ctx.config.downloadTimeoutMs);
    return { type: "file", path: output, mime: MIME_BY_EXTENSION[preset.container] };
  } catch (error) {
    await fsp.rm(output, { force: true });
    throw error;
  } finally {
    await fsp.rm(input, { force: true });
  }
}

export const facebookAdapter: PlatformAdapter = { platform: "facebook", analyze, produce };
