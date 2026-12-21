/**
 * yt-dlp extraction backend for YouTube and public Facebook video, audio and
 * caption files.
 *
 * Unlike the rest of DownIt this does not use an official API: yt-dlp reads
 * the same public page and player data a browser does. The platforms' terms
 * don't permit that, so the operator decides whether to enable it (it is used
 * when the binary is found; set YTDLP_ENABLED=0 to turn it off). Only
 * download what you own or are authorized to use.
 *
 * Guardrails, regardless of what the yt-dlp install supports:
 *  - Anonymous only: no cookies, no sign-in, no user/system config files
 *    (--ignore-config), so private, members-only and age-gated videos fail.
 *  - No geo-bypass, no proxies, no DRM formats, single videos only.
 *  - The URL is rebuilt from the validated video id or link; arguments are an array
 *    (no shell); format ids must be ones this module listed.
 *  - Output only to server-generated scratch paths, with size and time caps.
 */
import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import type { AudioOption, CaptionFormat, CaptionTrack, Platform, VideoOption } from "@/types/media";
import { parseMediaUrl } from "@/lib/validators/url";
import { safeRequest } from "@/lib/security/safe-fetch";
import { getConfig } from "@/lib/config";
import { AppError } from "@/lib/errors/app-error";
import { convertCaptions } from "./captions";
import { AUDIO_PRESETS, MIME_BY_EXTENSION, sortAudioOptions, sortVideoOptions, videoLabel } from "./formats";
import { audioArgs, runFfmpeg } from "./ffmpeg";
import { bundledBinary } from "./bundled";
import type { MediaProcessor, ProcessorFetchInput, ProcessorFile, ProcessorFormats, ProcessorInput } from "./processor";

// ─── yt-dlp JSON (the subset used) ──────────────────────────────────────────

export interface YtDlpFormat {
  format_id?: string;
  ext?: string;
  vcodec?: string | null;
  acodec?: string | null;
  width?: number | null;
  height?: number | null;
  url?: string | null;
  fps?: number | null;
  filesize?: number | null;
  filesize_approx?: number | null;
  tbr?: number | null;
  abr?: number | null;
  protocol?: string | null;
  has_drm?: boolean | null;
  language_preference?: number | null;
}

export interface YtDlpInfo {
  id?: string;
  title?: string | null;
  uploader?: string | null;
  channel?: string | null;
  thumbnail?: string | null;
  duration?: number | null;
  is_live?: boolean | null;
  live_status?: string | null;
  availability?: string | null;
  language?: string | null;
  formats?: YtDlpFormat[];
  subtitles?: Record<string, Array<{ ext?: string; name?: string }>>;
  automatic_captions?: Record<string, Array<{ ext?: string; name?: string }>>;
}

// ─── Mapping (pure, unit-tested) ────────────────────────────────────────────

const PART = "[A-Za-z0-9_-]{1,24}";
/** y:<fmt> · y:<video>+<audio> · y:mp3-192:<audio> */
const MEDIA_ID = new RegExp(`^y:(?:(mp3-\\d{2,3}):(${PART})|(${PART})(?:\\+(${PART}))?)$`);
/** y:m:<lang> (uploaded) · y:a:<lang> (auto-generated) */
const CAPTION_ID = /^y:([ma]):([A-Za-z0-9_-]{1,20})$/;
const LANG = /^[A-Za-z0-9_-]{1,20}$/;
const MAX_MANUAL_CAPTIONS = 40;

const hasVideo = (f: YtDlpFormat) => Boolean(f.vcodec && f.vcodec !== "none");
const hasAudio = (f: YtDlpFormat) => Boolean(f.acodec && f.acodec !== "none");
const sizeOf = (f: YtDlpFormat) => f.filesize ?? f.filesize_approx ?? null;
/** Dynamic-range-compressed duplicates ("140-drc") rank just below the standard track. */
const drcPenalty = (f: YtDlpFormat) => (f.format_id?.endsWith("-drc") ? -1000 : 0);
const kbps = (f: YtDlpFormat) => f.abr ?? f.tbr ?? null;
/** Quality by the shorter side, so a 1080×1920 vertical video reads as 1080p. */
const quality = (f: YtDlpFormat) => (f.width && f.height ? Math.min(f.width, f.height) : (f.height ?? null));
/** Facebook's ready-made "hd"/"sd" files: video with sound, but no codec or size details. */
const opaqueProgressive = (f: YtDlpFormat) =>
  !f.vcodec && !f.acodec && f.ext === "mp4" && (f.format_id === "hd" || f.format_id === "sd");

function usable(f: YtDlpFormat): boolean {
  return (
    typeof f.format_id === "string" &&
    new RegExp(`^${PART}$`).test(f.format_id) &&
    (f.protocol === "https" || f.protocol === "http") &&
    !f.has_drm &&
    (f.ext === "mp4" || f.ext === "webm" || f.ext === "m4a")
  );
}

function best<T>(items: T[], score: (item: T) => number): T | undefined {
  let top: T | undefined;
  let topScore = -Infinity;
  for (const item of items) {
    const s = score(item);
    if (s > topScore) {
      top = item;
      topScore = s;
    }
  }
  return top;
}

/** Turns yt-dlp's format list into DownIt options. `canMerge` = FFmpeg is available. */
export function mapYtDlpFormats(info: YtDlpInfo, canMerge: boolean): { video: VideoOption[]; audio: AudioOption[] } {
  const formats = (info.formats ?? []).filter(usable);

  // Audio-only streams, original-language track first (dubbed tracks rank lower).
  let audioOnly = formats.filter((f) => hasAudio(f) && !hasVideo(f));
  const topLang = Math.max(...audioOnly.map((f) => f.language_preference ?? -1), -1);
  audioOnly = audioOnly.filter((f) => (f.language_preference ?? -1) === topLang);
  const bestM4a = best(audioOnly.filter((f) => f.ext === "m4a"), (f) => (kbps(f) ?? 0) + drcPenalty(f));
  const bestWebmAudio = best(audioOnly.filter((f) => f.ext === "webm"), (f) => (kbps(f) ?? 0) + drcPenalty(f));

  // One option per (container, height, fps): progressive first, else best video-only + audio merged.
  const groups = new Map<string, YtDlpFormat[]>();
  for (const f of formats) {
    if (!hasVideo(f) || !quality(f) || f.ext === "m4a") continue;
    const fps = f.fps && f.fps > 30 ? Math.round(f.fps) : 30;
    const key = `${f.ext}:${quality(f)}:${fps}`;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }

  const video: VideoOption[] = [];
  for (const group of groups.values()) {
    const container = group[0].ext as "mp4" | "webm";
    const progressive = best(group.filter(hasAudio), (f) => f.tbr ?? 0);
    let id: string | null = null;
    let sizeBytes: number | null = null;
    let fps = group[0].fps ?? null;
    if (progressive) {
      id = `y:${progressive.format_id}`;
      sizeBytes = sizeOf(progressive);
      fps = progressive.fps ?? fps;
    } else if (canMerge) {
      const audio = container === "mp4" ? bestM4a : (bestWebmAudio ?? undefined);
      // Prefer H.264 in MP4 for the widest player support, then the highest bitrate.
      const picked = best(group, (f) => (f.vcodec?.startsWith("avc1") ? 1e6 : 0) + (f.tbr ?? 0));
      if (audio && picked) {
        id = `y:${picked.format_id}+${audio.format_id}`;
        const v = sizeOf(picked);
        const a = sizeOf(audio);
        sizeBytes = v !== null && a !== null ? v + a : null;
        fps = picked.fps ?? fps;
      }
    }
    if (!id) continue;
    const base = { container, height: quality(group[0]), fps };
    video.push({ id, ...base, hasAudio: true, sizeBytes, label: videoLabel(base) });
  }

  // WebM only where no MP4 exists at that height: fewer near-duplicate rows.
  const mp4Heights = new Set(video.filter((v) => v.container === "mp4").map((v) => v.height));
  const trimmed = video.filter((v) => v.container === "mp4" || !mp4Heights.has(v.height));

  // Nothing with a known resolution (Facebook without FFmpeg): offer its HD/SD files.
  if (!trimmed.length) {
    for (const f of formats.filter(opaqueProgressive).sort((a) => (a.format_id === "hd" ? -1 : 1))) {
      trimmed.push({
        id: `y:${f.format_id}`,
        container: "mp4",
        height: null,
        fps: null,
        hasAudio: true,
        sizeBytes: sizeOf(f),
        label: `MP4 · ${f.format_id === "hd" ? "HD" : "SD"}`,
      });
    }
  }

  const audio: AudioOption[] = [];
  for (const f of [bestM4a, bestWebmAudio]) {
    if (!f) continue;
    const container = f.ext === "m4a" ? "m4a" : "webm";
    const rate = kbps(f);
    audio.push({
      id: `y:${f.format_id}`,
      container,
      bitrateKbps: rate ? Math.round(rate) : null,
      sizeBytes: sizeOf(f),
      label: `${container === "m4a" ? "M4A" : "WEBM (Opus)"}${rate ? ` · ${Math.round(rate)} kbps` : ""}`,
      transcoded: false,
    });
  }
  const mp3Source = bestM4a ?? bestWebmAudio;
  if (canMerge && mp3Source) {
    // Converting up doesn't add quality: offer MP3 rates up to the source's own
    // (128 kbps is always offered as the compatible choice).
    const sourceRate = kbps(mp3Source);
    const ceiling = sourceRate === null ? Infinity : Math.max(128, sourceRate * 1.1);
    for (const preset of AUDIO_PRESETS.filter((p) => p.container === "mp3" && p.bitrateKbps <= ceiling)) {
      audio.push({
        id: `y:${preset.id}:${mp3Source.format_id}`,
        container: "mp3",
        bitrateKbps: preset.bitrateKbps,
        // Constant bitrate, so the size follows from the duration (plus a small tag header).
        sizeBytes: info.duration && info.duration > 0 ? Math.round((preset.bitrateKbps * 1000 * info.duration) / 8) : null,
        label: `MP3 · ${preset.bitrateKbps} kbps`,
        transcoded: true,
      });
    }
  }

  return { video: sortVideoOptions(trimmed), audio: sortAudioOptions(audio) };
}

/**
 * The best quality that exists only as separate video and audio streams, when
 * it's higher than anything offered without merging, or null.
 */
export function mergeOnlyHeight(info: YtDlpInfo, offered: VideoOption[]): number | null {
  const top = Math.max(
    0,
    ...(info.formats ?? []).filter((f) => usable(f) && hasVideo(f) && !hasAudio(f) && quality(f)).map((f) => quality(f)!),
  );
  const offeredTop = Math.max(0, ...offered.map((v) => v.height ?? 0));
  return top > offeredTop ? top : null;
}

/** Uploaded caption tracks, plus the auto-generated track in the video's own language. */
export function mapYtDlpCaptions(info: YtDlpInfo, languageName: (code: string) => string): CaptionTrack[] {
  const tracks: CaptionTrack[] = [];
  const hasVtt = (list?: Array<{ ext?: string }>) => Boolean(list?.some((s) => s.ext === "vtt"));
  for (const [lang, list] of Object.entries(info.subtitles ?? {})) {
    if (lang === "live_chat" || !LANG.test(lang) || !hasVtt(list)) continue;
    if (tracks.length >= MAX_MANUAL_CAPTIONS) break;
    tracks.push({
      id: `y:m:${lang}`,
      language: lang,
      languageName: languageName(lang),
      kind: "manual",
      formats: ["srt", "vtt"],
      downloadable: true,
      unavailableReason: null,
    });
  }
  // automatic_captions holds machine translations into every language; keep only the original.
  const auto = info.automatic_captions ?? {};
  const origKey = Object.keys(auto).find((k) => k.endsWith("-orig")) ?? (info.language && auto[info.language] ? info.language : null);
  if (origKey && LANG.test(origKey) && hasVtt(auto[origKey])) {
    const lang = origKey.replace(/-orig$/, "");
    tracks.push({
      id: `y:a:${origKey}`,
      language: lang,
      languageName: languageName(lang),
      kind: "auto",
      formats: ["srt", "vtt"],
      downloadable: true,
      unavailableReason: null,
    });
  }
  return tracks;
}

const VTT_TIME = /^(\d{2}:)?\d{2}:\d{2}\.\d{3}$/;
function vttSeconds(t: string): number {
  const parts = t.split(":").map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/**
 * YouTube's auto-generated WebVTT is "rolling": each cue repeats the previous
 * line, word timings are inline tags, and 10 ms filler cues hold the old line.
 * Rebuilds it as plain cues, each line shown once.
 */
export function cleanYouTubeAutoVtt(vtt: string): string {
  const blocks = vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const cues: string[] = [];
  let lastLine = "";
  for (const block of blocks) {
    const lines = block.split("\n");
    const timingAt = lines.findIndex((l) => l.includes("-->"));
    if (timingAt < 0) continue;
    const [startRaw, rest = ""] = lines[timingAt].split("-->").map((p) => p.trim());
    const endRaw = rest.split(/\s+/)[0];
    if (!VTT_TIME.test(startRaw) || !VTT_TIME.test(endRaw)) continue;
    if (vttSeconds(endRaw) - vttSeconds(startRaw) < 0.05) continue; // filler cue
    const text = lines
      .slice(timingAt + 1)
      .map((l) => l.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    // Drop the carried-over line(s) already shown in the previous cue.
    while (text.length && text[0] === lastLine) text.shift();
    if (!text.length) continue;
    lastLine = text[text.length - 1];
    cues.push(`${startRaw} --> ${endRaw}\n${text.join("\n")}`);
  }
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

/** Maps yt-dlp's error output to a safe, user-facing error. */
export function ytDlpError(
  stderr: string,
  fallback: "PROVIDER_ERROR" | "PROCESSING_FAILED" = "PROVIDER_ERROR",
  platform: Platform = "youtube",
): AppError {
  const s = stderr;
  const name = platform === "facebook" ? "Facebook" : "YouTube";
  if (/private video/i.test(s)) return new AppError("PRIVATE_CONTENT", "This video is private.");
  if (/confirm your age|age[- ]restricted|inappropriate for some users/i.test(s)) {
    return new AppError("RESTRICTED", "This video is age-restricted. DownIt won't bypass age verification.");
  }
  if (/available in your country|blocked it in your country|geo.?restrict/i.test(s)) {
    return new AppError("RESTRICTED", "This video isn't available in the server's region.");
  }
  if (/members[- ]only|join this channel|premium/i.test(s)) {
    return new AppError("RESTRICTED", "This video is only available to members or subscribers.");
  }
  if (/not a bot|sign in to confirm/i.test(s)) {
    return new AppError(
      "PROVIDER_ERROR",
      `${name} asked this server to sign in before serving the video. DownIt doesn't sign in on anyone's behalf; try again later.`,
    );
  }
  if (/HTTP Error 429|too many requests/i.test(s)) {
    return new AppError("PROVIDER_ERROR", `${name} is limiting requests from this server right now. Try again in a few minutes.`);
  }
  if (/log ?in|logged[- ]in|registered users|cookies/i.test(s)) {
    return new AppError("PRIVATE_CONTENT", "This video isn't public. DownIt only reads public videos and never signs in.");
  }
  if (/live event|is live|premieres? in|this live stream/i.test(s)) {
    return new AppError("FORMAT_UNAVAILABLE", "Live streams and premieres can be downloaded once they've ended.");
  }
  if (/video unavailable|has been removed|does not exist|account .* terminated|no longer available/i.test(s)) {
    return new AppError("NOT_FOUND", "This video doesn't exist or was removed.");
  }
  if (/max-filesize|larger than max/i.test(s)) {
    return new AppError("FILE_TOO_LARGE", "The file is larger than the configured limit.");
  }
  return fallback === "PROVIDER_ERROR"
    ? new AppError("PROVIDER_ERROR", `${name} didn't return the formats for this video.`)
    : new AppError("PROCESSING_FAILED", `Preparing the file from ${name} failed.`);
}

// ─── Process handling ───────────────────────────────────────────────────────

export interface YtDlpCommand {
  bin: string;
  /** Leading arguments, e.g. ["-m", "yt_dlp"] for a Python module install. */
  prefix: string[];
  version: string;
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(cmd: Pick<YtDlpCommand, "bin" | "prefix">, args: string[], timeoutMs: number, maxStdout = 64 * 1024 * 1024): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd.bin, [...cmd.prefix, ...args], {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      });
    } catch (error) {
      reject(error);
      return;
    }
    const out: Buffer[] = [];
    let outLen = 0;
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => {
      outLen += d.length;
      if (outLen <= maxStdout) out.push(d);
      else child.kill("SIGKILL");
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 16_000) stderr += d.toString("utf8");
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr });
    });
  });
}

/** yt-dlp ≥ 2025.11 needs a JavaScript runtime for YouTube; Node is already here. */
function jsRuntimeArgs(version: string): string[] {
  const [y, m] = version.split(".").map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m)) return [];
  return y > 2025 || (y === 2025 && m >= 11) ? ["--js-runtimes", `node:${process.execPath}`] : [];
}

function baseArgs(cmd: YtDlpCommand, cacheDir: string): string[] {
  return [
    "--ignore-config",
    "--no-playlist",
    "--no-warnings",
    "--no-progress",
    "--no-geo-bypass",
    "--no-mtime",
    "--encoding", "utf-8",
    "--socket-timeout", "20",
    "--retries", "3",
    "--cache-dir", cacheDir,
    ...jsRuntimeArgs(cmd.version),
  ];
}

const FACEBOOK_ID = /^\d{5,25}$/;

/** The page yt-dlp reads, rebuilt from validated input only. */
export function sourceUrl(input: ProcessorInput): string {
  if (input.platform === "youtube") {
    if (!/^[A-Za-z0-9_-]{11}$/.test(input.sourceId)) throw new AppError("INVALID_URL", "That YouTube link isn't valid.");
    return `https://www.youtube.com/watch?v=${input.sourceId}`;
  }
  if (input.platform === "facebook") {
    if (FACEBOOK_ID.test(input.sourceId)) return `https://www.facebook.com/watch/?v=${input.sourceId}`;
    // Share and fb.watch links: yt-dlp follows them on Facebook's own hosts.
    const parsed = parseMediaUrl(input.url);
    if (parsed.ok && parsed.ref.platform === "facebook") return parsed.ref.canonicalUrl;
    throw new AppError("INVALID_URL", "That Facebook link isn't valid.");
  }
  throw new AppError("UNSUPPORTED_PLATFORM", "This platform isn't supported.");
}

/** Facebook titles are often the whole post text plus " | Page name": keep the first line, trimmed. */
export function cleanTitle(title: string | null | undefined, author: string | null): string | null {
  let t = (title ?? "").split("\n")[0].replace(/\s+/g, " ").trim();
  if (author && t.endsWith(` | ${author}`)) t = t.slice(0, -` | ${author}`.length).trim();
  if (!t) return null;
  return t.length > 140 ? `${t.slice(0, 139).trimEnd()}…` : t;
}

async function removeOutputs(scratch: string): Promise<void> {
  const dir = path.dirname(scratch);
  const stem = path.basename(scratch).split(".")[0];
  const names = await fsp.readdir(dir).catch(() => [] as string[]);
  await Promise.all(names.filter((n) => n.startsWith(`${stem}.`)).map((n) => fsp.rm(path.join(dir, n), { force: true })));
}

/**
 * yt-dlp occasionally settles on a different final extension than requested.
 * Moves `<stem>.<anything>` (not a partial or per-format fragment) to `scratch`.
 */
async function adoptFinalOutput(scratch: string): Promise<void> {
  const dir = path.dirname(scratch);
  const stem = path.basename(scratch).split(".")[0];
  const names = await fsp.readdir(dir).catch(() => [] as string[]);
  const final = names.find(
    (n) => n.startsWith(`${stem}.`) && !/\.f[0-9A-Za-z_-]+\.[a-z0-9]+$/.test(n) && !/\.(part|ytdl|temp)$/.test(n),
  );
  if (final) await fsp.rename(path.join(dir, final), scratch);
}

async function exists(file: string): Promise<boolean> {
  return fsp.stat(file).then((s) => s.isFile(), () => false);
}

function detailsOf(info: YtDlpInfo, input: ProcessorInput): ProcessorFormats["details"] {
  const author = info.uploader?.trim() || info.channel?.trim() || null;
  const id =
    input.platform === "facebook" && info.id && FACEBOOK_ID.test(info.id) ? info.id : input.sourceId;
  const thumb = info.thumbnail && /^https:\/\//.test(info.thumbnail) ? info.thumbnail : null;
  return { sourceId: id, title: cleanTitle(info.title, author), author, thumbnailUrl: thumb };
}

/** Facebook's CDN hosts, the only place size checks may go. */
const FACEBOOK_CDN = [".fbcdn.net"];

/**
 * Facebook lists its streams without sizes, but its CDN reports each file's
 * exact size (Content-Length) to a HEAD request. Fills `filesize` where it can;
 * anything that fails or times out simply stays unknown.
 */
export async function probeFacebookSizes(info: YtDlpInfo, timeoutMs = 5000): Promise<void> {
  const missing = (info.formats ?? []).filter((f) => usable(f) && sizeOf(f) === null && typeof f.url === "string").slice(0, 12);
  await Promise.all(
    missing.map(async (f) => {
      try {
        const res = await safeRequest(f.url!, { allowedHosts: FACEBOOK_CDN, method: "HEAD", timeoutMs, maxRedirects: 2 });
        res.body.resume();
        const length = Number(res.headers["content-length"]);
        if (res.status === 200 && Number.isSafeInteger(length) && length > 0) f.filesize = length;
      } catch {
        // Size stays unknown.
      }
    }),
  );
}

export class YtDlpProcessor implements MediaProcessor {
  readonly name = "yt-dlp";

  constructor(
    private readonly cmd: YtDlpCommand,
    private readonly ffmpeg: string | null,
    private readonly opts: { analyzeTimeoutMs: number; downloadTimeoutMs: number; cacheDir: string },
  ) {}

  private args(extra: string[]): string[] {
    return [...baseArgs(this.cmd, this.opts.cacheDir), ...extra];
  }

  async discoverFormats(input: ProcessorInput): Promise<ProcessorFormats> {
    if (input.platform !== "youtube" && input.platform !== "facebook") return { video: [], audio: [] };
    const platform = input.platform;
    const name = platform === "facebook" ? "Facebook" : "YouTube";
    const url = sourceUrl(input);
    let result: RunResult;
    try {
      result = await run(this.cmd, this.args(["--skip-download", "--dump-single-json", "--", url]), this.opts.analyzeTimeoutMs);
    } catch (error) {
      throw new AppError("PROVIDER_ERROR", "The video extractor couldn't start.", { cause: error });
    }
    if (result.code !== 0) throw ytDlpError(result.stderr, "PROVIDER_ERROR", platform);
    let info: YtDlpInfo;
    try {
      info = JSON.parse(result.stdout) as YtDlpInfo;
    } catch {
      throw new AppError("PROVIDER_ERROR", `${name} returned details DownIt couldn't read.`);
    }
    if (info.is_live || info.live_status === "is_live" || info.live_status === "is_upcoming") {
      throw new AppError("FORMAT_UNAVAILABLE", "Live streams and premieres can be downloaded once they've ended.");
    }
    if (info.availability && ["private", "needs_auth", "premium_only", "subscriber_only"].includes(info.availability)) {
      throw ytDlpError(info.availability === "private" ? "private video" : "members-only", "PROVIDER_ERROR", platform);
    }
    const { languageName } = await import("@/lib/platforms/youtube");
    if (platform === "facebook") await probeFacebookSizes(info);
    const formats = mapYtDlpFormats(info, Boolean(this.ffmpeg));
    const missing = this.ffmpeg ? null : mergeOnlyHeight(info, formats.video);
    return {
      ...formats,
      limitations: missing
        ? [
            {
              scope: "video",
              code: "FFMPEG_MISSING",
              message: `Higher qualities (up to ${missing}p) need FFmpeg on the server: ${name} sends them as separate video and audio streams that have to be combined.`,
            },
            {
              scope: "audio",
              code: "FFMPEG_MISSING",
              message: "MP3 conversion needs FFmpeg on the server.",
            },
          ]
        : [],
      captions: mapYtDlpCaptions(info, (code) => languageName(code)),
      durationSeconds: typeof info.duration === "number" && info.duration > 0 ? Math.round(info.duration) : null,
      details: detailsOf(info, input),
    };
  }

  async fetch(input: ProcessorFetchInput): Promise<ProcessorFile> {
    const url = sourceUrl(input);
    if (input.kind === "caption") return this.fetchCaption(input, url);

    const match = MEDIA_ID.exec(input.formatId);
    if (!match) throw new AppError("FORMAT_UNAVAILABLE", "That format is no longer offered for this video.");
    const [, preset, presetSource, fmt, mergeAudio] = match;

    if (preset) {
      const spec = AUDIO_PRESETS.find((p) => p.id === preset && p.container === "mp3");
      if (!spec || !this.ffmpeg) throw new AppError("FORMAT_UNAVAILABLE", "MP3 conversion needs FFmpeg on the server.");
      // FFmpeg probes the content, so the source's temporary extension doesn't matter.
      const source = await this.download(presetSource, "m4a", input, url);
      const output = input.scratchPath("mp3");
      try {
        await runFfmpeg(this.ffmpeg, audioArgs(source, output, "mp3", spec.bitrateKbps), this.opts.downloadTimeoutMs);
      } catch (error) {
        await fsp.rm(output, { force: true });
        throw error;
      } finally {
        await fsp.rm(source, { force: true });
      }
      return { type: "file", path: output, mime: MIME_BY_EXTENSION.mp3 };
    }

    if (mergeAudio && !this.ffmpeg) {
      throw new AppError("FORMAT_UNAVAILABLE", "This quality needs FFmpeg on the server to combine video and audio.");
    }
    const webm = input.container === "webm";
    const ext = input.kind === "audio" ? (webm ? "webm" : "m4a") : webm ? "webm" : "mp4";
    const file = await this.download(mergeAudio ? `${fmt}+${mergeAudio}` : fmt, ext, input, url, Boolean(mergeAudio));
    const mime = input.kind === "audio" ? (webm ? "audio/webm" : "audio/mp4") : webm ? "video/webm" : "video/mp4";
    return { type: "file", path: file, mime };
  }

  private async download(format: string, ext: string, input: ProcessorFetchInput, url: string, merge = false): Promise<string> {
    const scratch = input.scratchPath(ext);
    const args = this.args([
      "-f", format,
      "-o", scratch.replace(/%/g, "%%"),
      "--max-filesize", String(input.maxBytes),
      "--no-part",
      ...(merge ? ["--merge-output-format", ext] : []),
      ...(this.ffmpeg ? ["--ffmpeg-location", this.ffmpeg] : []),
      "--",
      url,
    ]);
    let result: RunResult;
    try {
      result = await run(this.cmd, args, this.opts.downloadTimeoutMs, 1024 * 1024);
    } catch (error) {
      await removeOutputs(scratch);
      throw new AppError("PROCESSING_FAILED", "The video extractor couldn't start.", { cause: error });
    }
    if (result.code === 0 && !(await exists(scratch))) await adoptFinalOutput(scratch);
    if (result.code !== 0 || !(await exists(scratch))) {
      await removeOutputs(scratch);
      // yt-dlp exits 0 but writes nothing when --max-filesize skips a download.
      throw ytDlpError(`${result.stderr}\n${result.stdout}`, "PROCESSING_FAILED", input.platform);
    }
    return scratch;
  }

  private async fetchCaption(input: ProcessorFetchInput, url: string): Promise<ProcessorFile> {
    const match = CAPTION_ID.exec(input.formatId);
    if (!match) throw new AppError("CAPTIONS_UNAVAILABLE", "This caption track isn't available.");
    const [, kind, lang] = match;
    const format: CaptionFormat = input.captionFormat ?? "srt";
    const scratch = input.scratchPath("sub");
    const stem = scratch.slice(0, -".sub".length);
    const args = this.args([
      "--skip-download",
      kind === "m" ? "--write-subs" : "--write-auto-subs",
      "--sub-langs", lang,
      "--sub-format", "vtt",
      "-o", `${stem.replace(/%/g, "%%")}.%(ext)s`,
      "--",
      url,
    ]);
    let result: RunResult;
    try {
      result = await run(this.cmd, args, this.opts.analyzeTimeoutMs * 2, 1024 * 1024);
    } catch (error) {
      throw new AppError("PROCESSING_FAILED", "The caption extractor couldn't start.", { cause: error });
    }
    const dir = path.dirname(scratch);
    const base = path.basename(stem);
    const names = (await fsp.readdir(dir).catch(() => [] as string[])).filter((n) => n.startsWith(`${base}.`));
    const vtt = names.find((n) => n.endsWith(".vtt"));
    try {
      if (result.code !== 0 && !vtt) throw ytDlpError(result.stderr, "PROCESSING_FAILED", input.platform);
      if (!vtt) throw new AppError("CAPTIONS_UNAVAILABLE", "The platform didn't return this caption track.");
      const file = path.join(dir, vtt);
      const { size } = await fsp.stat(file);
      if (size > 10 * 1024 * 1024) throw new AppError("FILE_TOO_LARGE", "The caption file is unexpectedly large.");
      const raw = await fsp.readFile(file, "utf8");
      const text = convertCaptions(kind === "a" && input.platform === "youtube" ? cleanYouTubeAutoVtt(raw) : raw, format);
      return { type: "buffer", data: Buffer.from(text, "utf8"), mime: MIME_BY_EXTENSION[format] };
    } finally {
      await Promise.all(names.map((n) => fsp.rm(path.join(dir, n), { force: true })));
    }
  }
}

// ─── Detection ──────────────────────────────────────────────────────────────

let detected: { at: number; value: Promise<YtDlpCommand | null> } | null = null;
const RETRY_MISSING_MS = 60_000;

async function probe(bin: string, prefix: string[]): Promise<YtDlpCommand | null> {
  try {
    const res = await run({ bin, prefix }, ["--version"], 20_000, 4096);
    const version = res.stdout.trim().split(/\s+/)[0] ?? "";
    return res.code === 0 && /^\d{4}\.\d{2}\.\d{2}/.test(version) ? { bin, prefix, version } : null;
  } catch {
    return null;
  }
}

/**
 * Finds yt-dlp: YTDLP_PATH, else the binary bundled in ./bin, else `yt-dlp` on
 * PATH, else the Python module. Re-checks a miss after a minute.
 */
export function findYtDlp(): Promise<YtDlpCommand | null> {
  const now = Date.now();
  if (detected) {
    const stale = now - detected.at > RETRY_MISSING_MS;
    if (!stale) return detected.value;
    // Keep a found binary forever; only retry when it was missing.
    const value = detected.value;
    return value.then((found) => (found ? found : refresh()));
  }
  return refresh();
}

function refresh(): Promise<YtDlpCommand | null> {
  const value = (async () => {
    const config = getConfig();
    if (!config.ytDlpEnabled) return null;
    const candidates: Array<[string, string[]]> = config.ytDlpPath
      ? [[config.ytDlpPath, []]]
      : [
          ...((): Array<[string, string[]]> => {
            const bundled = bundledBinary("yt-dlp");
            return bundled ? [[bundled, []]] : [];
          })(),
          ["yt-dlp", []],
          ["python3", ["-m", "yt_dlp"]],
          ["python", ["-m", "yt_dlp"]],
          ["py", ["-m", "yt_dlp"]],
        ];
    for (const [bin, prefix] of candidates) {
      const found = await probe(bin, prefix);
      if (found) return found;
    }
    return null;
  })();
  detected = { at: Date.now(), value };
  return value;
}

export function resetYtDlpDetection(): void {
  detected = null;
}

export async function getYtDlpProcessor(ffmpeg: string | null): Promise<YtDlpProcessor | null> {
  const cmd = await findYtDlp();
  if (!cmd) return null;
  const config = getConfig();
  return new YtDlpProcessor(cmd, ffmpeg, {
    analyzeTimeoutMs: Math.max(45_000, config.requestTimeoutMs * 3),
    downloadTimeoutMs: config.downloadTimeoutMs,
    cacheDir: path.join(/*turbopackIgnore: true*/ config.dataDir, "yt-dlp-cache"),
  });
}
