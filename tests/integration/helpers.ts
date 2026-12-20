import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { vi } from "vitest";
import type { MediaInfo } from "@/types/media";
import { resetConfigForTests } from "@/lib/config";
import { closeDb } from "@/lib/db";
import { setStorageForTests } from "@/lib/storage";
import { setAdapterForTests } from "@/lib/platforms";
import type { PlatformAdapter } from "@/lib/platforms/types";
import { setMediaProcessorForTests } from "@/lib/media/processor";

export function useTempEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "downit-test-"));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
  process.env.FILE_TTL_MINUTES = "60";
  delete process.env.STORAGE_DIR;
  resetConfigForTests();
  closeDb();
  setStorageForTests(null);
  setMediaProcessorForTests(null);
  return {
    dir,
    cleanup() {
      closeDb();
      setStorageForTests(null);
      setAdapterForTests("facebook", null);
      setAdapterForTests("youtube", null);
      setMediaProcessorForTests(undefined);
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    },
  };
}

export const sampleMedia: MediaInfo = {
  platform: "facebook",
  sourceId: "10153231379946729",
  canonicalUrl: "https://www.facebook.com/watch/?v=10153231379946729",
  title: "Studio session / take 2",
  author: "Test Page",
  authorUrl: null,
  thumbnailUrl: "https://scontent.xx.fbcdn.net/thumb.jpg",
  durationSeconds: 61,
  video: [{ id: "source", container: "mp4", height: null, fps: null, hasAudio: true, sizeBytes: null, label: "MP4 · Source quality" }],
  audio: [],
  captions: [
    { id: "en_US", language: "en-US", languageName: "English", kind: "manual", formats: ["srt", "vtt"], downloadable: true, unavailableReason: null },
  ],
  limitations: [],
};

/** A fake adapter: deterministic, no network. */
export function fakeAdapter(overrides: Partial<PlatformAdapter> = {}): PlatformAdapter {
  return {
    platform: "facebook",
    analyze: vi.fn(async () => sampleMedia),
    produce: vi.fn(async (req) =>
      req.kind === "caption"
        ? { type: "buffer" as const, data: Buffer.from("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n"), mime: "text/vtt" }
        : { type: "stream" as const, stream: Readable.from([Buffer.from("fake-mp4-bytes")]), mime: "video/mp4" },
    ),
    ...overrides,
  };
}
