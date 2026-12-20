import type { AnalysisResult, DownloadJob } from "@/types/media";

export const ytResult: AnalysisResult = {
  analysisId: "analysis_1234",
  media: {
    platform: "youtube",
    sourceId: "dQw4w9WgXcQ",
    canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    title: "Quarterly product walkthrough",
    author: "Acme Studio",
    authorUrl: "https://www.youtube.com/@acme",
    thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    durationSeconds: 754,
    video: [
      { id: "p:1080", container: "mp4", height: 1080, fps: 30, hasAudio: true, sizeBytes: 120_000_000, label: "MP4 · 1080p" },
      { id: "p:720", container: "mp4", height: 720, fps: 30, hasAudio: true, sizeBytes: null, label: "MP4 · 720p" },
    ],
    audio: [{ id: "p:a1", container: "m4a", bitrateKbps: 128, sizeBytes: null, label: "M4A · 128 kbps", transcoded: false }],
    captions: [
      { id: "cap-en", language: "en", languageName: "English", kind: "manual", formats: ["srt", "vtt"], downloadable: true, unavailableReason: null },
      { id: "cap-es", language: "es", languageName: "Spanish", kind: "auto", formats: ["srt", "vtt"], downloadable: false, unavailableReason: "Owner authorization required." },
    ],
    limitations: [],
  },
};

export const noCaptionsResult: AnalysisResult = {
  analysisId: "analysis_5678",
  media: {
    ...ytResult.media,
    video: [],
    audio: [],
    captions: [],
    limitations: [
      { scope: "video", code: "OFFICIAL_API_NO_MEDIA", message: "YouTube's official API doesn't provide video or audio files." },
      { scope: "caption", code: "YOUTUBE_API_KEY_MISSING", message: "Caption tracks can't be listed until a YouTube Data API key is configured." },
    ],
  },
};

export function makeJob(overrides: Partial<DownloadJob> = {}): DownloadJob {
  return {
    id: "job_aaaaaaaa",
    ticketNumber: 7,
    platform: "youtube",
    kind: "video",
    optionId: "p:1080",
    captionFormat: null,
    formatLabel: "MP4 · 1080p",
    title: "Quarterly product walkthrough",
    thumbnailUrl: null,
    sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    status: "queued",
    error: null,
    fileName: null,
    sizeBytes: null,
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    updatedAt: new Date().toISOString(),
    expiresAt: null,
    downloadUrl: null,
    ...overrides,
  };
}

export function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
