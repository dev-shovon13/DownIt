/**
 * Browser-level API mocks. The real backend is never asked to reach YouTube
 * or Facebook during E2E runs; every /api call is answered here.
 */
import type { Page, Route } from "@playwright/test";
import type { AnalysisResult, DownloadJob, JobStatus } from "../../types/media";

export const YT_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
export const FB_URL = "https://www.facebook.com/watch/?v=10153231379946729";

export const ytAnalysis: AnalysisResult = {
  analysisId: "analysis_e2e_yt",
  media: {
    platform: "youtube",
    sourceId: "dQw4w9WgXcQ",
    canonicalUrl: YT_URL,
    title: "Quarterly product walkthrough — Q3 release notes",
    author: "Acme Studio",
    authorUrl: "https://www.youtube.com/@acme",
    thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    durationSeconds: 754,
    video: [
      { id: "p:1080", container: "mp4", height: 1080, fps: 30, hasAudio: true, sizeBytes: 182_452_224, label: "MP4 · 1080p" },
      { id: "p:720", container: "mp4", height: 720, fps: 30, hasAudio: true, sizeBytes: 96_468_992, label: "MP4 · 720p" },
      { id: "p:480", container: "mp4", height: 480, fps: 30, hasAudio: true, sizeBytes: null, label: "MP4 · 480p" },
    ],
    audio: [
      { id: "p:a128", container: "m4a", bitrateKbps: 128, sizeBytes: 12_058_624, label: "M4A · 128 kbps", transcoded: false },
      { id: "p:a160", container: "webm", bitrateKbps: 160, sizeBytes: null, label: "WEBM · 160 kbps", transcoded: false },
    ],
    captions: [
      { id: "cap-en", language: "en", languageName: "English", kind: "manual", formats: ["srt", "vtt"], downloadable: true, unavailableReason: null },
      { id: "cap-en-auto", language: "en", languageName: "English", kind: "auto", formats: ["srt", "vtt"], downloadable: true, unavailableReason: null },
      {
        id: "cap-de",
        language: "de",
        languageName: "German",
        kind: "manual",
        formats: ["srt", "vtt"],
        downloadable: false,
        unavailableReason: "YouTube only releases caption files to the channel owner. Connect the owner's account on the server to download them.",
      },
    ],
    limitations: [],
  },
};

export const fbAnalysisNoCaptions: AnalysisResult = {
  analysisId: "analysis_e2e_fb",
  media: {
    platform: "facebook",
    sourceId: "10153231379946729",
    canonicalUrl: FB_URL,
    title: "Behind the scenes: studio session",
    author: "Acme Studio",
    authorUrl: null,
    thumbnailUrl: "https://scontent.xx.fbcdn.net/thumb.jpg",
    durationSeconds: 61,
    video: [{ id: "source", container: "mp4", height: null, fps: null, hasAudio: true, sizeBytes: null, label: "MP4 · Source quality" }],
    audio: [],
    captions: [],
    limitations: [
      { scope: "audio", code: "FFMPEG_MISSING", message: "Audio-only files need FFmpeg on the server, which isn't installed." },
      { scope: "caption", code: "CAPTIONS_NOT_LISTED", message: "Facebook didn't return caption tracks for this video." },
    ],
  },
};

const THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4c3ab8"/><stop offset="1" stop-color="#1d1b2e"/></linearGradient></defs>
<rect width="480" height="270" fill="url(#g)"/><circle cx="360" cy="90" r="70" fill="#8b7cf0" opacity=".45"/>
<rect x="40" y="186" width="220" height="14" rx="7" fill="#fff" opacity=".85"/><rect x="40" y="210" width="140" height="10" rx="5" fill="#fff" opacity=".5"/></svg>`;

type Scenario = "success" | "fail" | "expired";

interface Options {
  analysis?: AnalysisResult | ((url: string) => AnalysisResult | { status: number; code: string; message: string });
  /** How the next created job behaves. */
  scenario?: Scenario;
  /** Polls spent in queued/processing before resolving. */
  pollsPerStep?: number;
  analyzeDelayMs?: number;
  history?: DownloadJob[];
}

export interface MockApi {
  jobs: Map<string, DownloadJob>;
  analyzeCalls: string[];
  setScenario(s: Scenario): void;
}

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

export function job(overrides: Partial<DownloadJob> = {}): DownloadJob {
  const now = new Date();
  return {
    id: `job_${Math.random().toString(36).slice(2, 10)}`,
    ticketNumber: 1,
    platform: "youtube",
    kind: "video",
    optionId: "p:1080",
    captionFormat: null,
    formatLabel: "MP4 · 1080p",
    title: ytAnalysis.media.title,
    thumbnailUrl: ytAnalysis.media.thumbnailUrl,
    sourceUrl: YT_URL,
    status: "queued",
    error: null,
    fileName: null,
    sizeBytes: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: null,
    downloadUrl: null,
    ...overrides,
  };
}

export async function mockApi(page: Page, options: Options = {}): Promise<MockApi> {
  const jobs = new Map<string, DownloadJob>();
  const polls = new Map<string, number>();
  const scenarios = new Map<string, Scenario>();
  let scenario: Scenario = options.scenario ?? "success";
  let ticket = 0;
  const pollsPerStep = options.pollsPerStep ?? 1;
  const analyzeCalls: string[] = [];
  for (const j of options.history ?? []) {
    jobs.set(j.id, j);
    ticket = Math.max(ticket, j.ticketNumber);
  }

  await page.route(/https:\/\/(i\.ytimg\.com|scontent\.xx\.fbcdn\.net)\/.*/, (route) =>
    route.fulfill({ status: 200, contentType: "image/svg+xml", body: THUMB_SVG }),
  );

  await page.route("**/api/analyze", async (route) => {
    const { url } = route.request().postDataJSON() as { url: string };
    analyzeCalls.push(url);
    if (options.analyzeDelayMs) await new Promise((r) => setTimeout(r, options.analyzeDelayMs));
    const a = typeof options.analysis === "function" ? options.analysis(url) : (options.analysis ?? (url.includes("facebook") ? fbAnalysisNoCaptions : ytAnalysis));
    if ("code" in a) return json(route, a.status, { error: { code: a.code, message: a.message } });
    return json(route, 200, a);
  });

  const order = () => [...jobs.values()].sort((x, y) => y.createdAt.localeCompare(x.createdAt));

  await page.route("**/api/downloads", async (route) => {
    const method = route.request().method();
    if (method === "GET") return json(route, 200, { jobs: order() });
    if (method === "DELETE") {
      jobs.clear();
      return json(route, 200, { ok: true });
    }
    const body = route.request().postDataJSON() as { analysisId: string; kind: DownloadJob["kind"]; optionId: string; captionFormat?: "srt" | "vtt" | null };
    const media = body.analysisId === fbAnalysisNoCaptions.analysisId ? fbAnalysisNoCaptions.media : ytAnalysis.media;
    const option =
      body.kind === "video"
        ? media.video.find((o) => o.id === body.optionId)?.label
        : body.kind === "audio"
          ? media.audio.find((o) => o.id === body.optionId)?.label
          : `${(body.captionFormat ?? "srt").toUpperCase()} · ${media.captions.find((c) => c.id === body.optionId)?.languageName}`;
    const created = job({
      ticketNumber: ++ticket,
      platform: media.platform,
      kind: body.kind,
      optionId: body.optionId,
      captionFormat: body.captionFormat ?? null,
      formatLabel: option ?? body.optionId,
      title: media.title,
      thumbnailUrl: media.thumbnailUrl,
      sourceUrl: media.canonicalUrl,
    });
    jobs.set(created.id, created);
    scenarios.set(created.id, scenario);
    return json(route, 202, { job: created });
  });

  await page.route(/\/api\/downloads\/[^/?]+$/, async (route) => {
    const id = route.request().url().split("/").pop()!;
    const current = jobs.get(id);
    const method = route.request().method();
    if (!current) return json(route, 404, { error: { code: "JOB_NOT_FOUND", message: "That download doesn't exist." } });
    if (method === "DELETE") {
      jobs.delete(id);
      return json(route, 200, { ok: true });
    }
    if (method === "POST") {
      const retried = { ...current, status: "queued" as JobStatus, error: null };
      jobs.set(id, retried);
      scenarios.set(id, "success");
      polls.set(id, 0);
      return json(route, 202, { job: retried });
    }
    const n = (polls.get(id) ?? 0) + 1;
    polls.set(id, n);
    let next = current;
    if (current.status === "queued" && n >= pollsPerStep) next = { ...current, status: "processing" };
    else if (current.status === "processing" && n >= pollsPerStep * 2) {
      const s = scenarios.get(id) ?? "success";
      if (s === "fail") {
        next = { ...current, status: "failed", error: { code: "PROVIDER_ERROR", message: "The platform didn't return the file." } };
      } else {
        const ext = current.kind === "caption" ? (current.captionFormat ?? "srt") : current.kind === "audio" ? "m4a" : "mp4";
        const expiresAt = s === "expired" ? new Date(Date.now() + 2500).toISOString() : new Date(Date.now() + 3_600_000).toISOString();
        next = {
          ...current,
          status: "ready",
          fileName: `walkthrough.${ext}`,
          sizeBytes: 2_048,
          expiresAt,
          downloadUrl: `/api/files/${id}?t=mocktoken`,
        };
      }
    }
    jobs.set(id, next);
    return json(route, 200, { job: next });
  });

  await page.route(/\/api\/files\/[^/?]+\?t=/, async (route) => {
    const id = route.request().url().split("/api/files/")[1].split("?")[0];
    const current = jobs.get(id);
    if (!current || !current.expiresAt || new Date(current.expiresAt).getTime() < Date.now()) {
      return json(route, 410, { error: { code: "EXPIRED", message: "This file has expired." } });
    }
    return route.fulfill({
      status: 200,
      headers: {
        "content-type": "video/mp4",
        "content-disposition": `attachment; filename="${current.fileName}"`,
      },
      body: Buffer.from("mock-file-bytes"),
    });
  });

  return {
    jobs,
    analyzeCalls,
    setScenario(s) {
      scenario = s;
    },
  };
}
