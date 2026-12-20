/** Typed browser client for DownIt's API. Every response is schema-validated. */
import { z } from "zod";
import type { AnalysisResult, CaptionFormat, DownloadJob, DownloadKind } from "@/types/media";
import {
  analysisResultSchema,
  errorResponseSchema,
  jobListResponseSchema,
  jobResponseSchema,
} from "@/lib/validators/api";

const okSchema = z.object({ ok: z.literal(true) });

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

async function request<S extends z.ZodType>(
  path: string,
  schema: S,
  init: RequestInit = {},
): Promise<z.infer<S>> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: { accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("NETWORK_ERROR", "Can't reach DownIt. Check your connection.", 0);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = errorResponseSchema.safeParse(data);
    if (parsed.success) throw new ApiError(parsed.data.error.code, parsed.data.error.message, res.status);
    throw new ApiError(res.status === 429 ? "RATE_LIMITED" : "INTERNAL", "Something went wrong.", res.status);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError("INTERNAL", "The server sent an unexpected response.", res.status);
  return parsed.data;
}

export function analyze(url: string, signal?: AbortSignal): Promise<AnalysisResult> {
  return request("/api/analyze", analysisResultSchema, {
    method: "POST",
    body: JSON.stringify({ url }),
    signal,
  });
}

export async function createDownload(input: {
  analysisId: string;
  kind: DownloadKind;
  optionId: string;
  captionFormat?: CaptionFormat | null;
}): Promise<DownloadJob> {
  const { job } = await request("/api/downloads", jobResponseSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return job;
}

export async function getDownload(id: string): Promise<DownloadJob> {
  const { job } = await request(`/api/downloads/${encodeURIComponent(id)}`, jobResponseSchema);
  return job;
}

export async function retryDownload(id: string): Promise<DownloadJob> {
  const { job } = await request(`/api/downloads/${encodeURIComponent(id)}`, jobResponseSchema, { method: "POST" });
  return job;
}

export async function listDownloads(): Promise<DownloadJob[]> {
  const { jobs } = await request("/api/downloads", jobListResponseSchema);
  return jobs;
}

export async function removeDownload(id: string): Promise<void> {
  await request(`/api/downloads/${encodeURIComponent(id)}`, okSchema, { method: "DELETE" });
}

export async function clearDownloads(): Promise<void> {
  await request("/api/downloads", okSchema, { method: "DELETE" });
}
