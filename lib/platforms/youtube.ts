/**
 * YouTube integration through official interfaces only:
 *  - oEmbed (no key)            → title, channel, thumbnail
 *  - Data API v3 (API key)      → duration, privacy/age/region status, caption track list
 *  - Data API v3 (owner OAuth)  → caption file download (captions.download)
 *
 * YouTube's official APIs do not provide video or audio files. Those come
 * from the media processor slot: an operator's HTTP service, or local yt-dlp
 * (lib/media/ytdlp.ts), which can also supply caption files when the owner
 * OAuth token isn't configured.
 */
import type { CaptionTrack, Limitation, MediaInfo } from "@/types/media";
import type { MediaRef, YouTubeRef } from "@/lib/validators/url";
import { AppError } from "@/lib/errors/app-error";
import type { ProcessorFile } from "@/lib/media/processor";
import { safeFetchJson, safeFetchText } from "@/lib/security/safe-fetch";
import { convertCaptions } from "@/lib/media/captions";
import { MIME_BY_EXTENSION, sortAudioOptions, sortCaptionTracks, sortVideoOptions } from "@/lib/media/formats";
import { parseIsoDuration } from "@/lib/utils/format";
import type { Artifact, PlatformAdapter, PlatformContext, ProduceContext, ProduceRequest } from "./types";

const OEMBED_HOSTS = ["www.youtube.com"];
const API_HOSTS = ["www.googleapis.com", "youtube.googleapis.com"];
const API = "https://www.googleapis.com/youtube/v3";

interface OEmbed {
  title?: string;
  author_name?: string;
  author_url?: string;
  thumbnail_url?: string;
}

interface ApiVideo {
  snippet?: {
    title?: string;
    channelTitle?: string;
    channelId?: string;
    thumbnails?: Record<string, { url?: string; width?: number }>;
  };
  contentDetails?: {
    duration?: string;
    contentRating?: { ytRating?: string };
    regionRestriction?: { blocked?: string[]; allowed?: string[] };
  };
  status?: { privacyStatus?: string; uploadStatus?: string };
}

interface ApiCaption {
  id?: string;
  snippet?: { language?: string; name?: string; trackKind?: string; status?: string };
}

const languageNames =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["en"], { type: "language" })
    : null;

export function languageName(code: string, fallback?: string): string {
  try {
    const name = languageNames?.of(code);
    if (name && name !== code) return name;
  } catch {
    /* invalid code */
  }
  return fallback || code;
}

const OAUTH_REASON =
  "YouTube only releases caption files to the channel owner. Connect the owner's account on the server to download them.";

function bestThumbnail(thumbs: Record<string, { url?: string }> | undefined): string | null {
  if (!thumbs) return null;
  for (const key of ["maxres", "standard", "high", "medium", "default"]) {
    const url = thumbs[key]?.url;
    if (url) return url;
  }
  return null;
}

export function mapCaptionTracks(items: ApiCaption[], canDownload: boolean): CaptionTrack[] {
  return sortCaptionTracks(
    items
      .filter((c) => c.id && c.snippet?.language && c.snippet.status !== "failed")
      .map((c) => {
        const kind = c.snippet!.trackKind?.toLowerCase();
        const code = c.snippet!.language!;
        const base = languageName(code);
        return {
          id: c.id!,
          language: code,
          languageName: c.snippet!.name ? `${base} (${c.snippet!.name})` : base,
          kind: kind === "asr" ? "auto" : kind === "standard" || kind === "forced" ? "manual" : "unknown",
          formats: ["srt", "vtt"],
          downloadable: canDownload,
          unavailableReason: canDownload ? null : OAUTH_REASON,
        } satisfies CaptionTrack;
      }),
  );
}

async function analyze(ref: MediaRef, ctx: PlatformContext): Promise<MediaInfo> {
  if (ref.platform !== "youtube") throw new AppError("UNSUPPORTED_PLATFORM", "Wrong adapter.");
  const yt = ref as YouTubeRef;
  const { config } = ctx;
  const timeoutMs = config.requestTimeoutMs;
  const limitations: Limitation[] = [];

  const oembedPromise = safeFetchJson<OEmbed>(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(yt.canonicalUrl)}`,
    { allowedHosts: OEMBED_HOSTS, timeoutMs },
  );

  let apiVideo: ApiVideo | null = null;
  let apiChecked = false;
  let captions: CaptionTrack[] = [];

  if (config.youtubeApiKey) {
    const key = encodeURIComponent(config.youtubeApiKey);
    const [videoRes, captionRes] = await Promise.all([
      safeFetchJson<{ items?: ApiVideo[]; error?: unknown }>(
        `${API}/videos?part=snippet,contentDetails,status&id=${yt.videoId}&key=${key}`,
        { allowedHosts: API_HOSTS, timeoutMs },
      ),
      safeFetchJson<{ items?: ApiCaption[] }>(`${API}/captions?part=snippet&videoId=${yt.videoId}&key=${key}`, {
        allowedHosts: API_HOSTS,
        timeoutMs,
      }).catch(() => null),
    ]);
    if (videoRes.status === 200) {
      apiChecked = true;
      apiVideo = videoRes.data?.items?.[0] ?? null;
    } else if (videoRes.status === 403 || videoRes.status === 400) {
      limitations.push({
        scope: "general",
        code: "YOUTUBE_API_REJECTED",
        message: "The YouTube Data API rejected the server's API key, so some details are missing.",
      });
    }
    if (captionRes?.status === 200) {
      captions = mapCaptionTracks(captionRes.data?.items ?? [], Boolean(config.youtubeOAuthAccessToken));
    } else {
      limitations.push({
        scope: "caption",
        code: "CAPTIONS_NOT_LISTED",
        message: "YouTube didn't return a caption list for this video.",
      });
    }
  } else {
    limitations.push({
      scope: "caption",
      code: "YOUTUBE_API_KEY_MISSING",
      message: "Caption tracks can't be listed until a YouTube Data API key is configured on the server.",
    });
  }

  const oembed = await oembedPromise;

  if (apiChecked && !apiVideo) {
    // The Data API hides private and deleted videos alike.
    if (oembed.status === 401 || oembed.status === 403) {
      throw new AppError("PRIVATE_CONTENT", "This video is private.");
    }
    throw new AppError("NOT_FOUND", "This video doesn't exist or was removed.");
  }
  if (apiVideo?.status?.uploadStatus && ["deleted", "rejected", "failed"].includes(apiVideo.status.uploadStatus)) {
    throw new AppError("NOT_FOUND", "This video was removed.");
  }
  if (apiVideo?.status?.privacyStatus === "private") {
    throw new AppError("PRIVATE_CONTENT", "This video is private.");
  }
  if (!apiVideo) {
    if (oembed.status === 404 || oembed.status === 400) {
      throw new AppError("NOT_FOUND", "This video doesn't exist or was removed.");
    }
    if (oembed.status === 401 || oembed.status === 403) {
      throw new AppError("PRIVATE_CONTENT", "This video is private or can't be shared.");
    }
    if (oembed.status !== 200 || !oembed.data?.title) {
      throw new AppError("PROVIDER_ERROR", "YouTube didn't return details for this video.");
    }
  }

  if (apiVideo?.contentDetails?.contentRating?.ytRating === "ytAgeRestricted") {
    limitations.push({
      scope: "general",
      code: "AGE_RESTRICTED",
      message: "This video is age-restricted. DownIt won't bypass age verification.",
    });
  }
  const region = apiVideo?.contentDetails?.regionRestriction;
  if (region?.blocked?.length || region?.allowed?.length) {
    limitations.push({
      scope: "general",
      code: "REGION_RESTRICTED",
      message: "This video is blocked in some regions.",
    });
  }

  let video: MediaInfo["video"] = [];
  let audio: MediaInfo["audio"] = [];
  let processorDuration: number | null = null;
  if (ctx.processor) {
    try {
      const found = await ctx.processor.discoverFormats({
        platform: "youtube",
        sourceId: yt.videoId,
        url: yt.canonicalUrl,
      });
      video = sortVideoOptions(found.video);
      audio = sortAudioOptions(found.audio);
      processorDuration = found.durationSeconds ?? null;
      limitations.push(...(found.limitations ?? []));
      // Prefer tracks the official API can deliver; otherwise use the processor's.
      if (found.captions?.length && !captions.some((t) => t.downloadable)) {
        captions = sortCaptionTracks(found.captions);
        for (let i = limitations.length - 1; i >= 0; i--) {
          if (limitations[i].scope === "caption") limitations.splice(i, 1);
        }
      }
      if (!video.length && !audio.length) {
        limitations.push({
          scope: "general",
          code: "NO_FORMATS",
          message: "YouTube didn't offer any downloadable video or audio formats for this video.",
        });
      }
    } catch (error) {
      const known = error instanceof AppError && error.code !== "INTERNAL";
      // Private or removed videos are errors for the whole analysis, not just the format list.
      if (known && (error.code === "PRIVATE_CONTENT" || error.code === "NOT_FOUND")) throw error;
      limitations.push({
        scope: "general",
        code: known ? error.code : "PROCESSOR_UNAVAILABLE",
        message: known
          ? error.message
          : "The media processor didn't respond, so video and audio formats couldn't be listed.",
      });
    }
  } else {
    const msg = "Video and audio downloads for YouTube aren't enabled on this server.";
    limitations.push({ scope: "video", code: "OFFICIAL_API_NO_MEDIA", message: msg });
    limitations.push({ scope: "audio", code: "OFFICIAL_API_NO_MEDIA", message: msg });
  }

  return {
    platform: "youtube",
    sourceId: yt.videoId,
    canonicalUrl: yt.canonicalUrl,
    title: apiVideo?.snippet?.title || oembed.data?.title || "Untitled video",
    author: apiVideo?.snippet?.channelTitle || oembed.data?.author_name || null,
    authorUrl:
      oembed.data?.author_url ||
      (apiVideo?.snippet?.channelId ? `https://www.youtube.com/channel/${apiVideo.snippet.channelId}` : null),
    thumbnailUrl:
      bestThumbnail(apiVideo?.snippet?.thumbnails) ||
      oembed.data?.thumbnail_url ||
      `https://i.ytimg.com/vi/${yt.videoId}/hqdefault.jpg`,
    durationSeconds: parseIsoDuration(apiVideo?.contentDetails?.duration) ?? processorDuration,
    video,
    audio,
    captions,
    limitations,
  };
}

async function produce(req: ProduceRequest, ctx: ProduceContext): Promise<Artifact> {
  const { media } = req;
  if (req.kind === "caption" && req.optionId.startsWith("y:")) {
    if (!ctx.processor) throw new AppError("CAPTIONS_UNAVAILABLE", "Caption downloads aren't enabled on this server.");
    return toArtifact(
      await ctx.processor.fetch({
        platform: "youtube",
        sourceId: media.sourceId,
        url: media.canonicalUrl,
        formatId: req.optionId,
        kind: "caption",
        captionFormat: req.captionFormat,
        scratchPath: (ext) => ctx.storage.scratchPath(ext),
        maxBytes: ctx.config.maxFileSizeBytes,
      }),
    );
  }
  if (req.kind === "caption") {
    const token = ctx.config.youtubeOAuthAccessToken;
    if (!token) throw new AppError("PROVIDER_NOT_CONFIGURED", OAUTH_REASON);
    const format = req.captionFormat ?? "srt";
    const res = await safeFetchText(
      `${API}/captions/${encodeURIComponent(req.optionId)}?tfmt=${format}`,
      {
        allowedHosts: API_HOSTS,
        timeoutMs: ctx.config.requestTimeoutMs * 3,
        headers: { authorization: `Bearer ${token}` },
        maxBytes: 10 * 1024 * 1024,
      },
    );
    if (res.status === 401) {
      throw new AppError("PROVIDER_NOT_CONFIGURED", "The connected YouTube account's token has expired.");
    }
    if (res.status === 403) {
      throw new AppError("RESTRICTED", "The connected YouTube account isn't allowed to download this caption track.");
    }
    if (res.status === 404) throw new AppError("CAPTIONS_UNAVAILABLE", "This caption track no longer exists.");
    if (res.status !== 200) throw new AppError("PROVIDER_ERROR", "YouTube didn't return the caption file.");
    let text: string;
    try {
      text = convertCaptions(res.text, format);
    } catch {
      throw new AppError("PROCESSING_FAILED", "YouTube returned captions in an unexpected format.");
    }
    return { type: "buffer", data: Buffer.from(text, "utf8"), mime: MIME_BY_EXTENSION[format] };
  }

  if (!ctx.processor) {
    throw new AppError("FORMAT_UNAVAILABLE", "Video and audio downloads for YouTube aren't enabled on this server.");
  }
  const option =
    req.kind === "video"
      ? media.video.find((o) => o.id === req.optionId)
      : media.audio.find((o) => o.id === req.optionId);
  return toArtifact(
    await ctx.processor.fetch({
      platform: "youtube",
      sourceId: media.sourceId,
      url: media.canonicalUrl,
      formatId: req.optionId,
      kind: req.kind,
      container: option?.container,
      scratchPath: (ext) => ctx.storage.scratchPath(ext),
      maxBytes: ctx.config.maxFileSizeBytes,
    }),
  );
}

function toArtifact(file: ProcessorFile): Artifact {
  if (file.type === "stream") return { type: "stream", stream: file.stream, mime: file.mime };
  if (file.type === "file") return { type: "file", path: file.path, mime: file.mime };
  return { type: "buffer", data: file.data, mime: file.mime };
}

export const youtubeAdapter: PlatformAdapter = { platform: "youtube", analyze, produce };
