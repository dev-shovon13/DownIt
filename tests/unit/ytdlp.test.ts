import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  YtDlpProcessor,
  cleanTitle,
  cleanYouTubeAutoVtt,
  mapYtDlpCaptions,
  mapYtDlpFormats,
  mergeOnlyHeight,
  probeFacebookSizes,
  sourceUrl,
  ytDlpError,
  type YtDlpInfo,
} from "@/lib/media/ytdlp";
import { convertCaptions } from "@/lib/media/captions";
import { safeRequest } from "@/lib/security/safe-fetch";

vi.mock("@/lib/security/safe-fetch", () => ({ safeRequest: vi.fn() }));
import type { ProcessorFetchInput } from "@/lib/media/processor";

const FAKE = path.resolve(import.meta.dirname, "../fixtures/fake-yt-dlp.mjs");

const info: YtDlpInfo = {
  id: "dQw4w9WgXcQ",
  duration: 212,
  language: "en",
  formats: [
    { format_id: "sb0", ext: "mhtml", vcodec: "none", acodec: "none", protocol: "mhtml" },
    { format_id: "139", ext: "m4a", vcodec: "none", acodec: "mp4a.40.5", abr: 48, filesize: 1_000, protocol: "https", language_preference: 10 },
    { format_id: "140", ext: "m4a", vcodec: "none", acodec: "mp4a.40.2", abr: 129.5, filesize: 3_000, protocol: "https", language_preference: 10 },
    { format_id: "140-dub", ext: "m4a", vcodec: "none", acodec: "mp4a.40.2", abr: 200, filesize: 9_000, protocol: "https", language_preference: -1 },
    { format_id: "251", ext: "webm", vcodec: "none", acodec: "opus", abr: 135, filesize: 3_200, protocol: "https", language_preference: 10 },
    { format_id: "18", ext: "mp4", vcodec: "avc1.42001E", acodec: "mp4a.40.2", height: 360, fps: 25, tbr: 500, filesize: 20_000, protocol: "https" },
    { format_id: "134", ext: "mp4", vcodec: "avc1.4d401e", acodec: "none", height: 360, fps: 25, tbr: 300, filesize: 10_000, protocol: "https" },
    { format_id: "136", ext: "mp4", vcodec: "avc1.4d401f", acodec: "none", height: 720, fps: 25, tbr: 1500, filesize: 50_000, protocol: "https" },
    { format_id: "398", ext: "mp4", vcodec: "av01.0.05M.08", acodec: "none", height: 720, fps: 25, tbr: 1700, filesize: 45_000, protocol: "https" },
    { format_id: "137", ext: "mp4", vcodec: "avc1.640028", acodec: "none", height: 1080, fps: 25, tbr: 4000, filesize: 100_000, protocol: "https" },
    { format_id: "248", ext: "webm", vcodec: "vp9", acodec: "none", height: 1080, fps: 25, tbr: 3000, filesize: 90_000, protocol: "https" },
    { format_id: "313", ext: "webm", vcodec: "vp9", acodec: "none", height: 2160, fps: 25, tbr: 18000, filesize: null, filesize_approx: 400_000, protocol: "https" },
    { format_id: "hls-1", ext: "mp4", vcodec: "avc1", acodec: "mp4a", height: 1080, protocol: "m3u8_native" },
    { format_id: "drm", ext: "mp4", vcodec: "avc1", acodec: "none", height: 1440, protocol: "https", has_drm: true },
    { format_id: "bad id!", ext: "mp4", vcodec: "avc1", acodec: "mp4a", height: 240, protocol: "https" },
  ],
  subtitles: {
    en: [{ ext: "json3" }, { ext: "vtt" }],
    de: [{ ext: "vtt" }],
    live_chat: [{ ext: "json" }],
    "x/../y": [{ ext: "vtt" }],
  },
  automatic_captions: {
    "en-orig": [{ ext: "vtt" }],
    en: [{ ext: "vtt" }],
    fr: [{ ext: "vtt" }],
  },
};

describe("yt-dlp format mapping", () => {
  it("lists merged and progressive video per height, best-first, with real sizes", () => {
    const { video } = mapYtDlpFormats(info, true);
    expect(video.map((v) => [v.label, v.id, v.sizeBytes])).toEqual([
      ["WEBM · 2160p", "y:313+251", 403_200],
      ["MP4 · 1080p", "y:137+140", 103_000],
      ["MP4 · 720p", "y:136+140", 53_000], // H.264 preferred over AV1
      ["MP4 · 360p", "y:18", 20_000], // progressive wins, no merge needed
    ]);
    expect(video.every((v) => v.hasAudio)).toBe(true);
  });

  it("skips streams it can't or shouldn't use", () => {
    const ids = [...mapYtDlpFormats(info, true).video, ...mapYtDlpFormats(info, true).audio].map((o) => o.id).join(" ");
    expect(ids).not.toMatch(/hls|drm|bad|sb0|140-dub/);
    expect(ids).not.toContain("y:248"); // WebM hidden where an MP4 exists at that height
  });

  it("offers only progressive formats without FFmpeg", () => {
    const { video, audio } = mapYtDlpFormats(info, false);
    expect(video.map((v) => v.id)).toEqual(["y:18"]);
    // …and says how much higher it could go with FFmpeg.
    expect(mergeOnlyHeight(info, video)).toBe(2160);
    expect(mergeOnlyHeight(info, mapYtDlpFormats(info, true).video)).toBeNull();
    expect(audio.map((a) => a.id)).toEqual(["y:251", "y:140"]);
  });

  it("lists original-language audio and MP3 conversions no better than the source", () => {
    const { audio } = mapYtDlpFormats(info, true);
    expect(audio.map((a) => [a.id, a.label, a.transcoded])).toEqual([
      ["y:251", "WEBM (Opus) · 135 kbps", false],
      ["y:140", "M4A · 130 kbps", false],
      ["y:mp3-128:140", "MP3 · 128 kbps", true],
    ]);
    // Constant-bitrate MP3: the size follows from the duration.
    expect(audio.find((a) => a.id === "y:mp3-128:140")?.sizeBytes).toBe((128_000 * info.duration!) / 8);
    // A high-bitrate source gets the higher MP3 rates too.
    const rich = mapYtDlpFormats(
      { formats: [{ format_id: "141", ext: "m4a", vcodec: "none", acodec: "mp4a.40.2", abr: 256, protocol: "https" }] },
      true,
    );
    expect(rich.audio.filter((a) => a.container === "mp3").map((a) => a.bitrateKbps)).toEqual([192, 128]);
  });

  it("names vertical videos by their shorter side and keeps Facebook's HD/SD files", () => {
    const fb = {
      formats: [
        { format_id: "1924015362118373a", ext: "m4a", vcodec: "none", acodec: "mp4a.40.5", abr: 45.8, protocol: "https" },
        { format_id: "sd", ext: "mp4", protocol: "https" },
        { format_id: "hd", ext: "mp4", protocol: "https" },
        { format_id: "1924016002118309v", ext: "mp4", vcodec: "vp09.00.31.08", acodec: "none", width: 720, height: 1280, tbr: 506, protocol: "https" },
        { format_id: "1924016008784975v", ext: "mp4", vcodec: "vp09.00.40.08", acodec: "none", width: 1080, height: 1920, tbr: 810, protocol: "https" },
      ],
    };
    expect(mapYtDlpFormats(fb, true).video.map((v) => [v.label, v.id])).toEqual([
      ["MP4 · 1080p", "y:1924016008784975v+1924015362118373a"],
      ["MP4 · 720p", "y:1924016002118309v+1924015362118373a"],
    ]);
    // Without FFmpeg, the ready-made files (with sound), HD first.
    expect(mapYtDlpFormats(fb, false).video.map((v) => [v.label, v.id, v.hasAudio])).toEqual([
      ["MP4 · HD", "y:hd", true],
      ["MP4 · SD", "y:sd", true],
    ]);
    expect(mergeOnlyHeight(fb, mapYtDlpFormats(fb, false).video)).toBe(1080);
  });

  it("prefers the standard audio track over its -drc duplicate", () => {
    const { audio } = mapYtDlpFormats(
      {
        formats: [
          { format_id: "140-drc", ext: "m4a", vcodec: "none", acodec: "mp4a.40.2", abr: 130, protocol: "https" },
          { format_id: "140", ext: "m4a", vcodec: "none", acodec: "mp4a.40.2", abr: 129.5, protocol: "https" },
        ],
      },
      false,
    );
    expect(audio.map((a) => a.id)).toEqual(["y:140"]);
  });

  it("handles a video with no usable formats", () => {
    expect(mapYtDlpFormats({ formats: [] }, true)).toEqual({ video: [], audio: [] });
    expect(mapYtDlpFormats({}, true)).toEqual({ video: [], audio: [] });
  });
});

describe("yt-dlp caption mapping", () => {
  it("keeps uploaded tracks and only the original auto-generated track", () => {
    const tracks = mapYtDlpCaptions(info, (code) => ({ en: "English", de: "German" })[code] ?? code);
    expect(tracks.map((t) => [t.id, t.languageName, t.kind])).toEqual([
      ["y:m:en", "English", "manual"],
      ["y:m:de", "German", "manual"],
      ["y:a:en-orig", "English", "auto"],
    ]);
    expect(tracks.every((t) => t.downloadable && t.formats.join() === "srt,vtt")).toBe(true);
  });

  it("returns nothing when there are no captions", () => {
    expect(mapYtDlpCaptions({}, (c) => c)).toEqual([]);
  });
});

describe("YouTube auto-caption cleanup", () => {
  // Shape of YouTube's real rolling auto-captions (trimmed).
  const rolling = [
    "WEBVTT",
    "Kind: captions",
    "Language: bn",
    "",
    "00:00:00.400 --> 00:00:03.169 align:start position:0%",
    " ",
    "কখনো<00:00:00.654><c> আমাদের</c><00:00:02.137><c> বড়</c>",
    "",
    "00:00:03.169 --> 00:00:03.179 align:start position:0%",
    "কখনো আমাদের বড়",
    " ",
    "",
    "00:00:03.179 --> 00:00:06.295 align:start position:0%",
    "কখনো আমাদের বড়",
    "সমস্যা<00:00:03.874><c> এটা</c>",
    "",
  ].join("\n");

  it("shows each line once, drops filler cues and inline word timings", () => {
    const srt = convertCaptions(cleanYouTubeAutoVtt(rolling), "srt");
    expect(srt).toBe("1\n00:00:00,400 --> 00:00:03,169\nকখনো আমাদের বড়\n\n2\n00:00:03,179 --> 00:00:06,295\nসমস্যা এটা\n");
  });

  it("never emits whitespace-only lines that would end an SRT cue early", () => {
    const srt = convertCaptions("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n \nHello\n\n00:00:03.000 --> 00:00:04.000\n \n", "srt");
    expect(srt).toBe("1\n00:00:01,000 --> 00:00:02,000\nHello\n");
  });
});

describe("yt-dlp error mapping", () => {
  it.each([
    ["ERROR: Private video. Sign in if you've been granted access", "PRIVATE_CONTENT"],
    ["ERROR: Sign in to confirm your age. This video may be inappropriate for some users.", "RESTRICTED"],
    ["ERROR: The uploader has not made this video available in your country", "RESTRICTED"],
    ["ERROR: Join this channel to get access to members-only content", "RESTRICTED"],
    ["ERROR: Sign in to confirm you're not a bot", "PROVIDER_ERROR"],
    ["ERROR: HTTP Error 429: Too Many Requests", "PROVIDER_ERROR"],
    ["ERROR: This live event will begin in 3 hours", "FORMAT_UNAVAILABLE"],
    ["ERROR: Video unavailable. This video has been removed by the uploader", "NOT_FOUND"],
    ["[download] File is larger than max-filesize", "FILE_TOO_LARGE"],
    ["something else entirely", "PROVIDER_ERROR"],
  ])("%s → %s", (stderr, code) => {
    expect(ytDlpError(stderr).code).toBe(code);
  });

  it("treats Facebook's sign-in wall as not public, and names the platform", () => {
    const err = ytDlpError("ERROR: [facebook] 123: You must log in to continue", "PROVIDER_ERROR", "facebook");
    expect(err.code).toBe("PRIVATE_CONTENT");
    expect(ytDlpError("odd", "PROVIDER_ERROR", "facebook").message).toBe("Facebook didn't return the formats for this video.");
    expect(ytDlpError("HTTP Error 429", "PROVIDER_ERROR", "facebook").message).toMatch(/^Facebook is limiting/);
  });

  it("never leaks raw tool output", () => {
    expect(ytDlpError("Traceback (most recent call last): /usr/lib/python3/secret.py").message).not.toMatch(/Traceback|secret/);
  });
});

describe("Facebook stream sizes", () => {
  it("asks Facebook's CDN for exact sizes, and leaves failures unknown", async () => {
    const request = vi.mocked(safeRequest);
    request.mockReset();
    request
      .mockResolvedValueOnce({ status: 200, headers: { "content-length": "4730000" }, finalUrl: "", body: { resume() {} } } as never)
      .mockRejectedValueOnce(new Error("timeout"));
    const info: YtDlpInfo = {
      formats: [
        { format_id: "9v", ext: "mp4", vcodec: "vp09", acodec: "none", height: 1920, width: 1080, protocol: "https", url: "https://video.xx.fbcdn.net/a.mp4" },
        { format_id: "9a", ext: "m4a", vcodec: "none", acodec: "mp4a.40.5", protocol: "https", url: "https://video.xx.fbcdn.net/b.mp4" },
        { format_id: "8v", ext: "mp4", vcodec: "vp09", acodec: "none", height: 720, filesize: 99, protocol: "https", url: "https://video.xx.fbcdn.net/c.mp4" },
      ],
    };
    await probeFacebookSizes(info);
    expect(info.formats!.map((f) => f.filesize ?? null)).toEqual([4_730_000, null, 99]);
    // Only formats without a size are checked, only with HEAD, only on Facebook's CDN.
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][1]).toMatchObject({ method: "HEAD", allowedHosts: [".fbcdn.net"] });
  });
});

describe("yt-dlp source URLs and titles", () => {
  it("rebuilds the page URL from validated input only", () => {
    expect(sourceUrl({ platform: "youtube", sourceId: "dQw4w9WgXcQ", url: "x" })).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(() => sourceUrl({ platform: "youtube", sourceId: "../etc", url: "x" })).toThrow();
    expect(sourceUrl({ platform: "facebook", sourceId: "1149171694602104", url: "x" })).toBe(
      "https://www.facebook.com/watch/?v=1149171694602104",
    );
    // Share links have no id yet: the validated, canonical share URL is used.
    expect(sourceUrl({ platform: "facebook", sourceId: "", url: "https://www.facebook.com/share/r/1FbbQ4E2Cz/?mibextid=abc" })).toBe(
      "https://www.facebook.com/share/r/1FbbQ4E2Cz/",
    );
    expect(() => sourceUrl({ platform: "facebook", sourceId: "", url: "https://evil.example/share/r/1FbbQ4E2Cz/" })).toThrow();
  });

  it("trims Facebook post text into a title", () => {
    expect(cleanTitle("Morning run   recap | Story Box", "Story Box")).toBe("Morning run recap");
    expect(cleanTitle("First line\nsecond line", null)).toBe("First line");
    expect(cleanTitle("x".repeat(200), null)).toHaveLength(140);
    expect(cleanTitle("   ", null)).toBeNull();
  });
});

describe("YtDlpProcessor (fake CLI)", () => {
  let dir: string;
  let log: string;
  let infoFile: string;
  const processor = (ffmpeg: string | null = "ffmpeg") =>
    new YtDlpProcessor({ bin: process.execPath, prefix: [FAKE], version: "2025.12.08" }, ffmpeg, {
      analyzeTimeoutMs: 20_000,
      downloadTimeoutMs: 20_000,
      cacheDir: path.join(dir, "cache"),
    });
  const input = (over: Partial<ProcessorFetchInput> = {}): ProcessorFetchInput => {
    let n = 0;
    return {
      platform: "youtube",
      sourceId: "dQw4w9WgXcQ",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      formatId: "y:137+140",
      kind: "video",
      container: "mp4",
      scratchPath: (ext) => path.join(dir, `scratch${n++}abc.${ext}`),
      maxBytes: 5_000_000,
      ...over,
    };
  };
  const loggedArgs = () => fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "downit-ytdlp-"));
    log = path.join(dir, "args.log");
    infoFile = path.join(dir, "info.json");
    fs.writeFileSync(infoFile, JSON.stringify(info));
    process.env.FAKE_YTDLP_LOG = log;
    process.env.FAKE_YTDLP_INFO = infoFile;
    process.env.FAKE_YTDLP_MODE = "ok";
  });
  afterEach(() => {
    delete process.env.FAKE_YTDLP_MODE;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("discovers formats, captions and duration with locked-down arguments", async () => {
    const found = await processor().discoverFormats({ platform: "youtube", sourceId: "dQw4w9WgXcQ", url: "ignored" });
    expect(found.video[0].id).toBe("y:313+251");
    expect(found.captions?.map((c) => c.id)).toContain("y:a:en-orig");
    expect(found.durationSeconds).toBe(212);
    const args = loggedArgs()[0];
    expect(args).toEqual(expect.arrayContaining(["--ignore-config", "--no-playlist", "--no-geo-bypass", "--dump-single-json"]));
    expect(args).toContain("--js-runtimes");
    expect(args.join(" ")).not.toMatch(/cookies|username|password|proxy/);
    // The URL is rebuilt from the validated id, after "--".
    expect(args.slice(-2)).toEqual(["--", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"]);
  });

  it("reads public Facebook videos, with their details, from a share link", async () => {
    fs.writeFileSync(
      infoFile,
      JSON.stringify({
        id: "1149171694602104",
        title: "Hall life | Story Box",
        uploader: "Story Box",
        thumbnail: "https://scontent.xx.fbcdn.net/t.jpg",
        duration: 74.07,
        formats: [
          { format_id: "1924015362118373a", ext: "m4a", vcodec: "none", acodec: "mp4a.40.5", abr: 45.8, protocol: "https" },
          { format_id: "1924016002118309v", ext: "mp4", vcodec: "vp09", acodec: "none", width: 720, height: 1280, protocol: "https" },
        ],
      }),
    );
    const found = await processor().discoverFormats({ platform: "facebook", sourceId: "", url: "https://www.facebook.com/share/r/1FbbQ4E2Cz/" });
    expect(found.details).toEqual({
      sourceId: "1149171694602104",
      title: "Hall life",
      author: "Story Box",
      thumbnailUrl: "https://scontent.xx.fbcdn.net/t.jpg",
    });
    expect(found.video.map((v) => v.label)).toEqual(["MP4 · 720p"]);
    expect(found.durationSeconds).toBe(74);
    expect(loggedArgs()[0].slice(-2)).toEqual(["--", "https://www.facebook.com/share/r/1FbbQ4E2Cz/"]);

    // Downloads go by the numeric id it found.
    await processor().fetch(input({ platform: "facebook", sourceId: "1149171694602104", url: "ignored", formatId: "y:1924016002118309v+1924015362118373a" }));
    expect(loggedArgs()[1].slice(-2)).toEqual(["--", "https://www.facebook.com/watch/?v=1149171694602104"]);
  });

  it("downloads a merged format into a scratch file", async () => {
    const file = await processor().fetch(input());
    expect(file).toMatchObject({ type: "file", mime: "video/mp4" });
    expect(file.type === "file" && fs.readFileSync(file.path, "utf8")).toBe("media:137+140");
    const args = loggedArgs()[0];
    expect(args).toEqual(expect.arrayContaining(["--merge-output-format", "mp4", "--ffmpeg-location", "ffmpeg", "--max-filesize", "5000000"]));
  });

  it("downloads native audio with the right MIME type", async () => {
    const file = await processor().fetch(input({ formatId: "y:251", kind: "audio", container: "webm" }));
    expect(file).toMatchObject({ type: "file", mime: "audio/webm" });
  });

  it("adopts a final file that landed under another extension and drops fragments", async () => {
    process.env.FAKE_YTDLP_MODE = "renamed";
    const file = await processor().fetch(input());
    expect(file.type === "file" && fs.readFileSync(file.path, "utf8")).toBe("merged-media");
  });

  it("rejects ids it never listed, and merges without FFmpeg", async () => {
    await expect(processor().fetch(input({ formatId: "y:137;rm -rf /" }))).rejects.toMatchObject({ code: "FORMAT_UNAVAILABLE" });
    await expect(processor().fetch(input({ formatId: "bestvideo" }))).rejects.toMatchObject({ code: "FORMAT_UNAVAILABLE" });
    await expect(processor(null).fetch(input())).rejects.toMatchObject({ code: "FORMAT_UNAVAILABLE" });
    await expect(processor().fetch(input({ sourceId: "../../etc" }))).rejects.toMatchObject({ code: "INVALID_URL" });
  });

  it("reports oversize files instead of pretending success", async () => {
    process.env.FAKE_YTDLP_MODE = "too-large";
    await expect(processor().fetch(input())).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(fs.readdirSync(dir).filter((n) => n.startsWith("scratch"))).toEqual([]);
  });

  it("maps extractor failures to user-facing errors", async () => {
    process.env.FAKE_YTDLP_MODE = "private";
    await expect(processor().discoverFormats({ platform: "youtube", sourceId: "dQw4w9WgXcQ", url: "" })).rejects.toMatchObject({
      code: "PRIVATE_CONTENT",
    });
    process.env.FAKE_YTDLP_MODE = "bot";
    await expect(processor().fetch(input())).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
  });

  it("fetches a caption track and converts it to SRT, leaving no files behind", async () => {
    const file = await processor().fetch(input({ formatId: "y:m:en", kind: "caption", captionFormat: "srt" }));
    expect(file.type).toBe("buffer");
    expect(file.mime).toBe("application/x-subrip");
    expect(file.type === "buffer" && file.data.toString()).toContain("00:00:01,000 --> 00:00:02,500");
    expect(loggedArgs()[0]).toEqual(expect.arrayContaining(["--write-subs", "--sub-langs", "en"]));
    expect(fs.readdirSync(dir).filter((n) => n.startsWith("scratch"))).toEqual([]);
    await expect(processor().fetch(input({ formatId: "y:m:en,de", kind: "caption" }))).rejects.toMatchObject({
      code: "CAPTIONS_UNAVAILABLE",
    });
  });
});
