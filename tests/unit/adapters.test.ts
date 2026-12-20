import { beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";

vi.mock("@/lib/security/safe-fetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/safe-fetch")>();
  return { ...actual, safeFetchJson: vi.fn(), safeFetchText: vi.fn(), safeRequest: vi.fn() };
});

import { safeFetchJson, safeFetchText, safeRequest } from "@/lib/security/safe-fetch";
import { youtubeAdapter, mapCaptionTracks } from "@/lib/platforms/youtube";
import { facebookAdapter, graphError, mapFacebookCaptions } from "@/lib/platforms/facebook";
import { parseMediaUrl, type MediaRef } from "@/lib/validators/url";
import type { PlatformContext } from "@/lib/platforms/types";
import type { ServerConfig } from "@/lib/config";
import type { MediaProcessor } from "@/lib/media/processor";
import type { MediaInfo } from "@/types/media";
import { AppError } from "@/lib/errors/app-error";

const json = vi.mocked(safeFetchJson);
const text = vi.mocked(safeFetchText);
const request = vi.mocked(safeRequest);

const baseConfig = {
  requestTimeoutMs: 1000,
  downloadTimeoutMs: 5000,
  maxFileSizeBytes: 10_000_000,
  youtubeApiKey: null,
  youtubeOAuthAccessToken: null,
  facebookAccessToken: null,
  facebookGraphVersion: "v23.0",
} as unknown as ServerConfig;

function ctx(overrides: Partial<ServerConfig> = {}, extra: Partial<PlatformContext> = {}): PlatformContext {
  return { config: { ...baseConfig, ...overrides }, ffmpeg: null, processor: null, ...extra };
}

function ref(url: string): MediaRef {
  const r = parseMediaUrl(url);
  if (!r.ok) throw new Error("bad url");
  return r.ref;
}

const yt = ref("https://youtu.be/dQw4w9WgXcQ");
const oembed = { title: "Real title", author_name: "Channel", author_url: "https://www.youtube.com/@c", thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" };

beforeEach(() => {
  json.mockReset();
  text.mockReset();
  request.mockReset();
});

describe("YouTube adapter", () => {
  it("returns real oEmbed metadata and honest limits without an API key", async () => {
    json.mockResolvedValueOnce({ status: 200, data: oembed, headers: {} });
    const media = await youtubeAdapter.analyze(yt, ctx());
    expect(media.title).toBe("Real title");
    expect(media.author).toBe("Channel");
    expect(media.video).toEqual([]);
    expect(media.audio).toEqual([]);
    expect(media.captions).toEqual([]);
    expect(media.limitations.map((l) => l.code)).toEqual(
      expect.arrayContaining(["OFFICIAL_API_NO_MEDIA", "YOUTUBE_API_KEY_MISSING"]),
    );
    expect(json).toHaveBeenCalledTimes(1);
    expect(String(json.mock.calls[0][0])).toContain("https://www.youtube.com/oembed?format=json&url=");
  });

  it("maps oEmbed 404 to NOT_FOUND and 401 to PRIVATE_CONTENT", async () => {
    json.mockResolvedValueOnce({ status: 404, data: null, headers: {} });
    await expect(youtubeAdapter.analyze(yt, ctx())).rejects.toMatchObject({ code: "NOT_FOUND" });
    json.mockResolvedValueOnce({ status: 401, data: null, headers: {} });
    await expect(youtubeAdapter.analyze(yt, ctx())).rejects.toMatchObject({ code: "PRIVATE_CONTENT" });
    json.mockResolvedValueOnce({ status: 500, data: null, headers: {} });
    await expect(youtubeAdapter.analyze(yt, ctx())).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
  });

  it("uses the Data API for duration, restrictions and caption tracks", async () => {
    json.mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/oembed")) return { status: 200, data: oembed, headers: {} };
      if (u.includes("/videos"))
        return {
          status: 200,
          headers: {},
          data: {
            items: [
              {
                snippet: { title: "API title", channelTitle: "API channel", thumbnails: { maxres: { url: "https://i.ytimg.com/max.jpg" } } },
                contentDetails: { duration: "PT3M33S", contentRating: { ytRating: "ytAgeRestricted" } },
                status: { privacyStatus: "public", uploadStatus: "processed" },
              },
            ],
          },
        };
      return {
        status: 200,
        headers: {},
        data: {
          items: [
            { id: "cap1", snippet: { language: "en", trackKind: "standard", name: "" } },
            { id: "cap2", snippet: { language: "en", trackKind: "asr", name: "" } },
            { id: "cap3", snippet: { language: "fr", trackKind: "standard", status: "failed" } },
          ],
        },
      };
    });
    const media = await youtubeAdapter.analyze(yt, ctx({ youtubeApiKey: "k" }));
    expect(media.title).toBe("API title");
    expect(media.durationSeconds).toBe(213);
    expect(media.thumbnailUrl).toBe("https://i.ytimg.com/max.jpg");
    expect(media.captions.map((c) => [c.id, c.kind, c.downloadable])).toEqual([
      ["cap1", "manual", false],
      ["cap2", "auto", false],
    ]);
    expect(media.captions[0].unavailableReason).toMatch(/owner/);
    expect(media.limitations.map((l) => l.code)).toContain("AGE_RESTRICTED");
  });

  it("reports private videos found via the Data API", async () => {
    json.mockImplementation(async (url) =>
      String(url).includes("/videos")
        ? { status: 200, headers: {}, data: { items: [] } }
        : String(url).includes("/oembed")
          ? { status: 401, headers: {}, data: null }
          : { status: 403, headers: {}, data: null },
    );
    await expect(youtubeAdapter.analyze(yt, ctx({ youtubeApiKey: "k" }))).rejects.toMatchObject({ code: "PRIVATE_CONTENT" });
  });

  it("lists processor formats only when an authorized processor is configured", async () => {
    json.mockResolvedValueOnce({ status: 200, data: oembed, headers: {} });
    const processor: MediaProcessor = {
      name: "test",
      discoverFormats: vi.fn().mockResolvedValue({
        video: [{ id: "p:a", container: "mp4", height: 720, fps: 30, hasAudio: true, sizeBytes: null, label: "MP4 · 720p" }],
        audio: [],
      }),
      fetch: vi.fn(),
    };
    const media = await youtubeAdapter.analyze(yt, ctx({}, { processor }));
    expect(media.video).toHaveLength(1);
    expect(media.limitations.map((l) => l.code)).not.toContain("OFFICIAL_API_NO_MEDIA");
  });

  it("uses processor captions and duration when the official API can't deliver them", async () => {
    json.mockResolvedValueOnce({ status: 200, data: oembed, headers: {} });
    const fetchFile = vi.fn().mockResolvedValue({ type: "buffer", data: Buffer.from("WEBVTT\n"), mime: "text/vtt" });
    const processor: MediaProcessor = {
      name: "test",
      discoverFormats: vi.fn().mockResolvedValue({
        video: [],
        audio: [{ id: "y:140", container: "m4a", bitrateKbps: 128, sizeBytes: null, label: "M4A · 128 kbps", transcoded: false }],
        captions: [
          { id: "y:m:en", language: "en", languageName: "English", kind: "manual", formats: ["srt", "vtt"], downloadable: true, unavailableReason: null },
        ],
        durationSeconds: 212,
      }),
      fetch: fetchFile,
    };
    const media = await youtubeAdapter.analyze(yt, ctx({}, { processor }));
    expect(media.captions.map((c) => c.id)).toEqual(["y:m:en"]);
    expect(media.durationSeconds).toBe(212);
    expect(media.limitations.map((l) => l.code)).not.toContain("YOUTUBE_API_KEY_MISSING");

    const storage = { scratchPath: (ext: string) => `scratch.${ext}` } as never;
    const artifact = await youtubeAdapter.produce(
      { media, kind: "caption", optionId: "y:m:en", captionFormat: "vtt" },
      { ...ctx({}, { processor }), storage },
    );
    expect(artifact).toMatchObject({ type: "buffer", mime: "text/vtt" });
    expect(fetchFile.mock.calls[0][0]).toMatchObject({ kind: "caption", formatId: "y:m:en", captionFormat: "vtt" });

    fetchFile.mockResolvedValueOnce({ type: "file", path: "scratch.m4a", mime: "audio/mp4" });
    const audio = await youtubeAdapter.produce({ media, kind: "audio", optionId: "y:140", captionFormat: null }, { ...ctx({}, { processor }), storage });
    expect(audio).toEqual({ type: "file", path: "scratch.m4a", mime: "audio/mp4" });
    expect(fetchFile.mock.calls[1][0]).toMatchObject({ kind: "audio", container: "m4a" });
  });

  it("explains extractor refusals, and fails the analysis for private videos", async () => {
    json.mockResolvedValueOnce({ status: 200, data: oembed, headers: {} });
    const refusing = (error: AppError): MediaProcessor => ({ name: "test", discoverFormats: vi.fn().mockRejectedValue(error), fetch: vi.fn() });
    const media = await youtubeAdapter.analyze(
      yt,
      ctx({}, { processor: refusing(new AppError("RESTRICTED", "This video is age-restricted. DownIt won't bypass age verification.")) }),
    );
    expect(media.limitations).toContainEqual(expect.objectContaining({ code: "RESTRICTED", message: expect.stringContaining("age-restricted") }));

    json.mockResolvedValueOnce({ status: 200, data: oembed, headers: {} });
    await expect(
      youtubeAdapter.analyze(yt, ctx({}, { processor: refusing(new AppError("PRIVATE_CONTENT", "This video is private.")) })),
    ).rejects.toMatchObject({ code: "PRIVATE_CONTENT" });
  });

  it("downloads captions only with owner OAuth", async () => {
    const media: MediaInfo = { platform: "youtube", sourceId: "dQw4w9WgXcQ", canonicalUrl: "", title: "", author: null, authorUrl: null, thumbnailUrl: null, durationSeconds: null, video: [], audio: [], captions: [], limitations: [] };
    const produceCtx = { ...ctx(), storage: {} as never };
    await expect(
      youtubeAdapter.produce({ media: { ...media }, kind: "caption", optionId: "cap1", captionFormat: "srt" }, produceCtx),
    ).rejects.toMatchObject({ code: "PROVIDER_NOT_CONFIGURED" });

    text.mockResolvedValueOnce({ status: 200, text: "1\n00:00:01,000 --> 00:00:02,000\nHi\n", headers: {}, finalUrl: "" });
    const artifact = await youtubeAdapter.produce(
      { media: { ...media }, kind: "caption", optionId: "cap1", captionFormat: "vtt" },
      { ...ctx({ youtubeOAuthAccessToken: "tok" }), storage: {} as never },
    );
    expect(artifact.type).toBe("buffer");
    expect(artifact.mime).toBe("text/vtt");
    expect(artifact.type === "buffer" && artifact.data.toString()).toContain("WEBVTT");
    expect(text.mock.calls[0][1].headers).toEqual({ authorization: "Bearer tok" });

    await expect(
      youtubeAdapter.produce({ media: { ...media }, kind: "video", optionId: "x", captionFormat: null }, produceCtx),
    ).rejects.toMatchObject({ code: "FORMAT_UNAVAILABLE" });
  });

  it("maps caption tracks", () => {
    expect(mapCaptionTracks([{ id: "c", snippet: { language: "es", trackKind: "forced" } }], true)[0]).toMatchObject({
      languageName: "Spanish",
      kind: "manual",
      downloadable: true,
    });
  });
});

describe("Facebook adapter", () => {
  const fb = ref("https://www.facebook.com/watch/?v=10153231379946729");

  it("explains missing credentials instead of faking data", async () => {
    await expect(facebookAdapter.analyze(fb, ctx())).rejects.toMatchObject({ code: "PROVIDER_NOT_CONFIGURED" });
    expect(json).not.toHaveBeenCalled();
  });

  it("maps Graph API errors", () => {
    expect(graphError({ error: { code: 190 } }, 400).code).toBe("PROVIDER_NOT_CONFIGURED");
    expect(graphError({ error: { code: 100, error_subcode: 33 } }, 400).code).toBe("NOT_FOUND");
    expect(graphError({ error: { code: 10 } }, 403).code).toBe("RESTRICTED");
    expect(graphError({ error: { code: 4 } }, 400).code).toBe("RATE_LIMITED");
    expect(graphError(null, 500).code).toBe("PROVIDER_ERROR");
  });

  it("returns source video and audio presets when FFmpeg exists", async () => {
    json.mockImplementation(async (url) =>
      String(url).includes("/captions")
        ? { status: 200, headers: {}, data: { data: [{ locale: "en_US", locale_name: "English (US)", is_auto_generated: false, uri: "https://x.fbcdn.net/c.srt" }, { locale: "es_ES" }] } }
        : {
            status: 200,
            headers: {},
            data: { id: "10153231379946729", title: "FB title", length: 61.4, picture: "https://x.fbcdn.net/p.jpg", source: "https://video.xx.fbcdn.net/v.mp4", from: { name: "Page" } },
          },
    );
    const media = await facebookAdapter.analyze(fb, ctx({ facebookAccessToken: "t" }, { ffmpeg: "ffmpeg" }));
    expect(media).toMatchObject({ title: "FB title", author: "Page", durationSeconds: 61 });
    expect(media.video.map((v) => v.id)).toEqual(["source"]);
    expect(media.audio.length).toBeGreaterThan(0);
    expect(media.captions.map((c) => [c.id, c.kind, c.downloadable])).toEqual([
      ["en_US", "manual", true],
      ["es_ES", "unknown", false],
    ]);
    const graphCall = String(json.mock.calls[0][0]);
    expect(graphCall).toContain("https://graph.facebook.com/v23.0/10153231379946729?");
  });

  it("explains when no file or FFmpeg is available", async () => {
    json.mockImplementation(async (url) =>
      String(url).includes("/captions")
        ? { status: 400, headers: {}, data: { error: { code: 100 } } }
        : { status: 200, headers: {}, data: { id: "1", description: "Line one\nLine two" } },
    );
    const media = await facebookAdapter.analyze(fb, ctx({ facebookAccessToken: "t" }));
    expect(media.title).toBe("Line one");
    expect(media.video).toEqual([]);
    expect(media.audio).toEqual([]);
    expect(media.captions).toEqual([]);
    expect(media.limitations.map((l) => `${l.scope}:${l.code}`)).toEqual([
      "video:SOURCE_NOT_RELEASED",
      "audio:SOURCE_NOT_RELEASED",
      "caption:CAPTIONS_NOT_LISTED",
    ]);
  });

  it("streams the video file with MIME validation", async () => {
    json.mockResolvedValue({ status: 200, headers: {}, data: { source: "https://video.xx.fbcdn.net/v.mp4" } });
    request.mockResolvedValueOnce({
      status: 200,
      headers: { "content-type": "video/mp4", "content-length": "4" },
      finalUrl: "",
      body: Readable.from([Buffer.from("data")]) as never,
    });
    const media = { platform: "facebook", sourceId: "1" } as never;
    const art = await facebookAdapter.produce(
      { media, kind: "video", optionId: "source", captionFormat: null },
      { ...ctx({ facebookAccessToken: "t" }), storage: {} as never },
    );
    expect(art.type).toBe("stream");
    expect(request.mock.calls[0][1].allowedHosts).toEqual([".fbcdn.net", ".facebook.com"]);

    request.mockResolvedValueOnce({
      status: 200,
      headers: { "content-type": "text/html" },
      finalUrl: "",
      body: Readable.from([Buffer.from("<html>")]) as never,
    });
    await expect(
      facebookAdapter.produce({ media, kind: "video", optionId: "source", captionFormat: null }, { ...ctx({ facebookAccessToken: "t" }), storage: {} as never }),
    ).rejects.toMatchObject({ code: "PROCESSING_FAILED" });
  });

  it("reads public videos through the processor when no token is configured", async () => {
    const fetchFile = vi.fn(async () => ({ type: "file" as const, path: "/scratch/x.mp4", mime: "video/mp4" }));
    const discover = vi.fn(async () => ({
      video: [{ id: "y:9v+9a", container: "mp4" as const, height: 720, fps: null, hasAudio: true, sizeBytes: null, label: "MP4 · 720p" }],
      audio: [],
      durationSeconds: 74,
      details: { sourceId: "1149171694602104", title: "Hall life", author: "Story Box", thumbnailUrl: "https://scontent.xx.fbcdn.net/t.jpg" },
    }));
    const processor: MediaProcessor = { name: "test", discoverFormats: discover, fetch: fetchFile };
    const share = ref("https://www.facebook.com/share/r/1FbbQ4E2Cz/");
    const media = await facebookAdapter.analyze(share, ctx({}, { processor }));
    expect(discover).toHaveBeenCalledWith({ platform: "facebook", sourceId: "", url: "https://www.facebook.com/share/r/1FbbQ4E2Cz/" });
    expect(json).not.toHaveBeenCalled(); // no Graph API call without a token
    expect(media).toMatchObject({
      sourceId: "1149171694602104",
      canonicalUrl: "https://www.facebook.com/reel/1149171694602104",
      title: "Hall life",
      author: "Story Box",
      durationSeconds: 74,
    });
    expect(media.video.map((v) => v.id)).toEqual(["y:9v+9a"]);
    expect(media.limitations.map((l) => `${l.scope}:${l.code}`)).toEqual(["audio:NO_FORMATS", "caption:CAPTIONS_NOT_LISTED"]);

    const art = await facebookAdapter.produce(
      { media, kind: "video", optionId: "y:9v+9a", captionFormat: null },
      { ...ctx({}, { processor }), storage: { scratchPath: () => "/scratch/x.mp4" } as never },
    );
    expect(art).toEqual({ type: "file", path: "/scratch/x.mp4", mime: "video/mp4" });
    expect(fetchFile).toHaveBeenCalledWith(expect.objectContaining({ platform: "facebook", sourceId: "1149171694602104", formatId: "y:9v+9a", container: "mp4" }));
  });

  it("passes a private or missing video's error straight through", async () => {
    const processor: MediaProcessor = {
      name: "test",
      discoverFormats: async () => {
        throw new AppError("PRIVATE_CONTENT", "This video isn't public. DownIt only reads public videos and never signs in.");
      },
      fetch: async () => {
        throw new Error("unused");
      },
    };
    await expect(facebookAdapter.analyze(fb, ctx({}, { processor }))).rejects.toMatchObject({ code: "PRIVATE_CONTENT" });
  });

  it("maps caption tracks", () => {
    expect(mapFacebookCaptions([{ locale: "de_DE", is_auto_generated: true, uri: "u" }])[0]).toMatchObject({
      language: "de-DE",
      kind: "auto",
      downloadable: true,
    });
  });
});
