"use client";

/**
 * Global download-job state shared by the results panel, the homepage
 * history strip and /history. Server is the source of truth; this store is
 * a cache that polling keeps fresh while any job is in flight.
 */
import { create } from "zustand";
import type { CaptionFormat, DownloadJob, DownloadKind } from "@/types/media";
import * as api from "@/lib/api/client";
import { saveFile } from "@/lib/utils/save-file";

export type LoadState = "idle" | "loading" | "loaded" | "error";

/** Which ready files this browser has already saved (job id → time), kept across reloads. */
const SAVED_KEY = "downit-saved";
const SAVED_MAX = 200;

function readSaved(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(([id, at]) => /^[A-Za-z0-9_-]{1,64}$/.test(id) && typeof at === "number"),
    );
  } catch {
    return {};
  }
}

function writeSaved(saved: Record<string, number>): void {
  try {
    const recent = Object.entries(saved).sort((a, b) => b[1] - a[1]).slice(0, SAVED_MAX);
    localStorage.setItem(SAVED_KEY, JSON.stringify(Object.fromEntries(recent)));
  } catch {
    // Storage full or blocked: the marker just won't survive a reload.
  }
}

interface DownloadsState {
  jobs: Record<string, DownloadJob>;
  order: string[];
  loadState: LoadState;
  loadError: api.ApiError | null;
  /** Jobs started or retried in this tab: their file downloads as soon as it is ready. */
  autoSave: Record<string, true>;
  /** Saves the file if this tab is waiting for it; returns whether it did. */
  saveIfWaiting: (job: DownloadJob) => boolean;
  /** Ready files this browser has saved at least once. */
  saved: Record<string, number>;
  markSaved: (id: string) => void;
  load: () => Promise<void>;
  upsert: (job: DownloadJob) => DownloadJob | undefined;
  start: (input: {
    analysisId: string;
    kind: DownloadKind;
    optionId: string;
    captionFormat?: CaptionFormat | null;
  }) => Promise<DownloadJob>;
  retry: (id: string) => Promise<DownloadJob>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  refresh: (id: string) => Promise<DownloadJob | null>;
}

function sortOrder(jobs: Record<string, DownloadJob>): string[] {
  return Object.values(jobs)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((j) => j.id);
}

export const useDownloads = create<DownloadsState>((set, get) => ({
  jobs: {},
  order: [],
  loadState: "idle",
  loadError: null,
  autoSave: {},
  saved: {},

  saveIfWaiting(job) {
    if (!get().autoSave[job.id] || job.status !== "ready" || !job.downloadUrl) return false;
    const autoSave = { ...get().autoSave };
    delete autoSave[job.id];
    set({ autoSave });
    saveFile(job.downloadUrl, job.fileName);
    get().markSaved(job.id);
    return true;
  },

  markSaved(id) {
    const saved = { ...get().saved, [id]: Date.now() };
    set({ saved });
    writeSaved(saved);
  },

  async load() {
    if (get().loadState === "loading") return;
    // Read after hydration (load runs in an effect), so server and client HTML match.
    set({ loadState: "loading", loadError: null, saved: { ...readSaved(), ...get().saved } });
    try {
      const list = await api.listDownloads();
      const jobs = Object.fromEntries(list.map((j) => [j.id, j]));
      set({ jobs, order: sortOrder(jobs), loadState: "loaded" });
    } catch (error) {
      set({
        loadState: "error",
        loadError: error instanceof api.ApiError ? error : new api.ApiError("INTERNAL", "Failed to load history.", 0),
      });
    }
  },

  /** Inserts or replaces a job; returns the previous version. */
  upsert(job) {
    const prev = get().jobs[job.id];
    const jobs = { ...get().jobs, [job.id]: job };
    set({ jobs, order: prev ? get().order : sortOrder(jobs) });
    return prev;
  },

  async start(input) {
    const job = await api.createDownload(input);
    get().upsert(job);
    set({ autoSave: { ...get().autoSave, [job.id]: true } });
    get().saveIfWaiting(job);
    return job;
  },

  async retry(id) {
    const job = await api.retryDownload(id);
    get().upsert(job);
    set({ autoSave: { ...get().autoSave, [job.id]: true } });
    get().saveIfWaiting(job);
    return job;
  },

  async remove(id) {
    await api.removeDownload(id);
    const jobs = { ...get().jobs };
    delete jobs[id];
    const autoSave = { ...get().autoSave };
    delete autoSave[id];
    const saved = { ...get().saved };
    delete saved[id];
    writeSaved(saved);
    set({ jobs, order: get().order.filter((x) => x !== id), autoSave, saved });
  },

  async clear() {
    await api.clearDownloads();
    writeSaved({});
    set({ jobs: {}, order: [], autoSave: {}, saved: {} });
  },

  async refresh(id) {
    try {
      const job = await api.getDownload(id);
      get().upsert(job);
      return job;
    } catch (error) {
      if (error instanceof api.ApiError && error.code === "JOB_NOT_FOUND") {
        const jobs = { ...get().jobs };
        delete jobs[id];
        set({ jobs, order: get().order.filter((x) => x !== id) });
      }
      return null;
    }
  },
}));

export const selectJobs = (s: DownloadsState) => s.order.map((id) => s.jobs[id]).filter(Boolean);
