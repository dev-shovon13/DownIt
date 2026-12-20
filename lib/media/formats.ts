/** Format catalogue, option ordering and MIME rules (client-safe). */
import type {
  AudioOption,
  CaptionFormat,
  CaptionTrack,
  DownloadKind,
  MediaInfo,
  VideoOption,
} from "@/types/media";

export const MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  weba: "audio/webm",
  srt: "application/x-subrip",
  vtt: "text/vtt",
};

const ALLOWED_MIME: Record<DownloadKind, readonly string[]> = {
  video: ["video/mp4", "video/webm"],
  audio: ["audio/mpeg", "audio/mp4", "audio/webm", "audio/aac"],
  caption: ["application/x-subrip", "text/vtt", "text/plain"],
};

/** Normalizes a Content-Type header ("video/mp4; codecs=…" → "video/mp4"). */
export function baseMime(contentType: string | null | undefined): string {
  return (contentType ?? "").split(";")[0].trim().toLowerCase();
}

export function isAllowedMime(kind: DownloadKind, contentType: string | null | undefined): boolean {
  return ALLOWED_MIME[kind].includes(baseMime(contentType));
}

/** Transcoded audio presets offered when the worker has FFmpeg. */
export const AUDIO_PRESETS: ReadonlyArray<{
  id: string;
  container: "mp3" | "m4a";
  bitrateKbps: number;
}> = [
  { id: "mp3-320", container: "mp3", bitrateKbps: 320 },
  { id: "mp3-192", container: "mp3", bitrateKbps: 192 },
  { id: "mp3-128", container: "mp3", bitrateKbps: 128 },
  { id: "m4a-192", container: "m4a", bitrateKbps: 192 },
];

export function transcodedAudioOptions(): AudioOption[] {
  return AUDIO_PRESETS.map((p) => ({
    id: p.id,
    container: p.container,
    bitrateKbps: p.bitrateKbps,
    sizeBytes: null,
    label: `${p.container.toUpperCase()} · ${p.bitrateKbps} kbps`,
    transcoded: true,
  }));
}

export function videoLabel(o: Pick<VideoOption, "container" | "height" | "fps">): string {
  const res = o.height ? `${o.height}p` : "Source quality";
  const fps = o.fps && o.fps > 30 ? ` ${Math.round(o.fps)}fps` : "";
  return `${o.container.toUpperCase()} · ${res}${fps}`;
}

/**
 * Orders video options best-first (height desc, then MP4 before WebM, then
 * higher fps) and drops exact duplicates of (container, height, fps).
 */
export function sortVideoOptions(options: VideoOption[]): VideoOption[] {
  const seen = new Set<string>();
  return [...options]
    .sort((a, b) => {
      const h = (b.height ?? -1) - (a.height ?? -1);
      if (h !== 0) return h;
      if (a.container !== b.container) return a.container === "mp4" ? -1 : 1;
      return (b.fps ?? 0) - (a.fps ?? 0);
    })
    .filter((o) => {
      // Options without a known resolution (e.g. Facebook's HD and SD files) differ by label.
      const key = `${o.container}:${o.height ?? o.label}:${o.fps}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function sortAudioOptions(options: AudioOption[]): AudioOption[] {
  return [...options].sort((a, b) => (b.bitrateKbps ?? 0) - (a.bitrateKbps ?? 0));
}

/** Manual tracks first, then by language name. */
export function sortCaptionTracks(tracks: CaptionTrack[]): CaptionTrack[] {
  const rank = { manual: 0, unknown: 1, auto: 2 } as const;
  return [...tracks].sort(
    (a, b) => rank[a.kind] - rank[b.kind] || a.languageName.localeCompare(b.languageName),
  );
}

export type ResolvedOption =
  | { kind: "video"; option: VideoOption; extension: string; label: string }
  | { kind: "audio"; option: AudioOption; extension: string; label: string }
  | { kind: "caption"; option: CaptionTrack; extension: CaptionFormat; label: string };

/**
 * Looks up the option a client asked for inside the server-side analysis
 * snapshot. Returns null when it does not exist or is not downloadable, so
 * clients can never request a format the analysis did not offer.
 */
export function resolveOption(
  media: MediaInfo,
  kind: DownloadKind,
  optionId: string,
  captionFormat: CaptionFormat | null,
): ResolvedOption | null {
  if (kind === "video") {
    const option = media.video.find((o) => o.id === optionId);
    return option ? { kind, option, extension: option.container, label: option.label } : null;
  }
  if (kind === "audio") {
    const option = media.audio.find((o) => o.id === optionId);
    if (!option) return null;
    const extension = option.container === "original" ? "m4a" : option.container === "webm" ? "weba" : option.container;
    return { kind, option, extension, label: option.label };
  }
  const option = media.captions.find((t) => t.id === optionId);
  if (!option || !option.downloadable) return null;
  const format = captionFormat ?? option.formats[0];
  if (!format || !option.formats.includes(format)) return null;
  const auto = option.kind === "auto" ? " (auto)" : "";
  return {
    kind,
    option,
    extension: format,
    label: `${format.toUpperCase()} · ${option.languageName}${auto}`,
  };
}
