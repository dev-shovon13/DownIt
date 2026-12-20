import { describe, expect, it } from "vitest";
import type { MediaInfo, VideoOption } from "@/types/media";
import { convertCaptions, detectCaptionFormat, srtToVtt, vttToSrt } from "@/lib/media/captions";
import {
  baseMime,
  isAllowedMime,
  resolveOption,
  sortCaptionTracks,
  sortVideoOptions,
  transcodedAudioOptions,
  videoLabel,
} from "@/lib/media/formats";
import { audioArgs } from "@/lib/media/ffmpeg";
import { contentDisposition, sanitizeFilename } from "@/lib/utils/filename";
import { formatBytes, formatDuration, formatRemaining, formatTicketNumber, parseIsoDuration } from "@/lib/utils/format";

const SRT = `1
00:00:01,000 --> 00:00:03,500
Hello <i>world</i>

2
00:00:04,000 --> 00:00:06,000
Second line
`;

const VTT = `WEBVTT
Kind: captions

NOTE a comment
that spans lines

intro
00:01.000 --> 00:03.500 align:start position:10%
Hello <c.yellow>world</c>

00:00:04.000 --> 00:00:06.000
Second line
`;

describe("captions", () => {
  it("detects formats", () => {
    expect(detectCaptionFormat(SRT)).toBe("srt");
    expect(detectCaptionFormat(VTT)).toBe("vtt");
    expect(detectCaptionFormat("\uFEFFWEBVTT\n\n")).toBe("vtt");
    expect(detectCaptionFormat("<html>nope</html>")).toBeNull();
  });

  it("converts SRT to VTT", () => {
    const out = srtToVtt(SRT);
    expect(out.startsWith("WEBVTT\n\n")).toBe(true);
    expect(out).toContain("00:00:01.000 --> 00:00:03.500");
  });

  it("converts VTT to SRT, dropping notes, cue ids, settings and tags", () => {
    const out = vttToSrt(VTT);
    expect(out).toBe(`1
00:00:01,000 --> 00:00:03,500
Hello world

2
00:00:04,000 --> 00:00:06,000
Second line
`);
  });

  it("refuses unrecognized input", () => {
    expect(() => convertCaptions("not captions", "srt")).toThrow();
    expect(convertCaptions(SRT, "srt")).toBe(SRT);
  });
});

const v = (height: number | null, container: "mp4" | "webm" = "mp4", fps: number | null = 30): VideoOption => ({
  id: `${container}-${height}-${fps}`,
  container,
  height,
  fps,
  hasAudio: true,
  sizeBytes: null,
  label: videoLabel({ container, height, fps }),
});

describe("format selection", () => {
  it("orders video best-first, prefers MP4, dedupes", () => {
    const sorted = sortVideoOptions([v(480), v(1080, "webm"), v(1080), v(720), v(1080), v(null)]);
    expect(sorted.map((o) => o.id)).toEqual(["mp4-1080-30", "webm-1080-30", "mp4-720-30", "mp4-480-30", "mp4-null-30"]);
  });

  it("labels formats", () => {
    expect(videoLabel({ container: "mp4", height: 1080, fps: 60 })).toBe("MP4 · 1080p 60fps");
    expect(videoLabel({ container: "mp4", height: null, fps: null })).toBe("MP4 · Source quality");
    expect(transcodedAudioOptions().map((a) => a.label)).toContain("MP3 · 192 kbps");
  });

  it("orders manual captions before auto-generated", () => {
    const base = { formats: ["srt" as const], downloadable: true, unavailableReason: null };
    const sorted = sortCaptionTracks([
      { id: "a", language: "en", languageName: "English", kind: "auto", ...base },
      { id: "b", language: "fr", languageName: "French", kind: "manual", ...base },
      { id: "c", language: "de", languageName: "German", kind: "manual", ...base },
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["b", "c", "a"]);
  });

  const media: MediaInfo = {
    platform: "facebook",
    sourceId: "1",
    canonicalUrl: "https://www.facebook.com/watch/?v=1",
    title: "T",
    author: null,
    authorUrl: null,
    thumbnailUrl: null,
    durationSeconds: null,
    video: [v(720)],
    audio: transcodedAudioOptions(),
    captions: [
      { id: "en_US", language: "en-US", languageName: "English", kind: "manual", formats: ["srt", "vtt"], downloadable: true, unavailableReason: null },
      { id: "fr_FR", language: "fr-FR", languageName: "French", kind: "auto", formats: ["srt"], downloadable: false, unavailableReason: "No file" },
    ],
    limitations: [],
  };

  it("resolves only options the analysis offered", () => {
    expect(resolveOption(media, "video", "mp4-720-30", null)?.extension).toBe("mp4");
    expect(resolveOption(media, "video", "mp4-2160-30", null)).toBeNull();
    expect(resolveOption(media, "audio", "mp3-320", null)?.extension).toBe("mp3");
    expect(resolveOption(media, "audio", "m4a-192", null)?.extension).toBe("m4a");
    expect(resolveOption(media, "caption", "en_US", "vtt")?.label).toBe("VTT · English");
    expect(resolveOption(media, "caption", "en_US", null)?.extension).toBe("srt");
  });

  it("handles caption availability", () => {
    expect(resolveOption(media, "caption", "fr_FR", "srt")).toBeNull(); // listed but not downloadable
    expect(resolveOption(media, "caption", "de_DE", "srt")).toBeNull(); // not listed
    expect(resolveOption({ ...media, captions: [{ ...media.captions[0], formats: ["srt"] }] }, "caption", "en_US", "vtt")).toBeNull();
  });

  it("validates MIME types per kind", () => {
    expect(baseMime("video/mp4; codecs=avc1")).toBe("video/mp4");
    expect(isAllowedMime("video", "video/mp4")).toBe(true);
    expect(isAllowedMime("video", "text/html")).toBe(false);
    expect(isAllowedMime("audio", "audio/mpeg")).toBe(true);
    expect(isAllowedMime("audio", "video/mp4")).toBe(false);
    expect(isAllowedMime("caption", "text/vtt")).toBe(true);
    expect(isAllowedMime("caption", "application/javascript")).toBe(false);
    expect(isAllowedMime("video", null)).toBe(false);
  });

  it("builds FFmpeg args without a shell", () => {
    const args = audioArgs("/in.mp4", "/out.mp3", "mp3", 192);
    expect(args).toContain("libmp3lame");
    expect(args).toContain("192k");
    expect(args.slice(-1)[0]).toBe("/out.mp3");
    expect(audioArgs("/in.mp4", "/out.m4a", "m4a", 192)).toContain("aac");
  });
});

describe("filenames (input sanitization)", () => {
  it("strips path separators, control characters and reserved names", () => {
    expect(sanitizeFilename("../../etc/passwd", "mp4")).toBe("etc passwd.mp4");
    expect(sanitizeFilename('a<b>c:"d|e?*f', "mp3")).toBe("a b c d e f.mp3");
    expect(sanitizeFilename("hello\u0000\u001fworld", "srt")).toBe("helloworld.srt");
    expect(sanitizeFilename("CON", "mp4")).toBe("download.mp4");
    expect(sanitizeFilename("   ...   ", "mp4")).toBe("download.mp4");
    expect(sanitizeFilename("x", "m/p4")).toBe("x.mp4");
  });

  it("bounds length", () => {
    const name = sanitizeFilename("a".repeat(500), "mp4");
    expect(name.length).toBeLessThanOrEqual(120);
    expect(name.endsWith(".mp4")).toBe(true);
  });

  it("builds RFC 6266 Content-Disposition", () => {
    const header = contentDisposition("Café – live.mp4");
    expect(header).toContain('filename="Caf_ _ live.mp4"');
    expect(header).toContain("filename*=UTF-8''Caf%C3%A9%20%E2%80%93%20live.mp4");
  });
});

describe("display formatting", () => {
  it("formats durations and sizes", () => {
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(null)).toBeNull();
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
    expect(formatBytes(null)).toBeNull();
  });

  it("parses ISO-8601 durations", () => {
    expect(parseIsoDuration("PT3M33S")).toBe(213);
    expect(parseIsoDuration("PT1H")).toBe(3600);
    expect(parseIsoDuration("P1DT2S")).toBe(86402);
    expect(parseIsoDuration("garbage")).toBeNull();
  });

  it("formats ticket numbers and remaining time", () => {
    expect(formatTicketNumber(42)).toBe("No. 0042");
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(formatRemaining("2026-01-01T00:42:00Z", now)).toBe("in 42 min");
    expect(formatRemaining("2026-01-01T03:00:00Z", now)).toBe("in 3 h");
    expect(formatRemaining("2025-12-31T23:00:00Z", now)).toBe("expired");
  });
});
