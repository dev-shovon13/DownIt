import { afterEach, describe, expect, it, vi } from "vitest";
import { canTransition, effectiveStatus, isActive, isTerminal, STATUS_LABELS } from "@/lib/jobs/status";
import { AppError, httpStatusFor, toAppError } from "@/lib/errors/app-error";
import { copyFor, ERROR_CODES, ERROR_COPY, isErrorCode } from "@/lib/errors/codes";
import { analyze, ApiError, createDownload, listDownloads } from "@/lib/api/client";
import { analysisResultSchema, downloadJobSchema } from "@/lib/validators/api";

describe("job status", () => {
  it("allows only valid transitions", () => {
    expect(canTransition("queued", "processing")).toBe(true);
    expect(canTransition("processing", "ready")).toBe(true);
    expect(canTransition("processing", "failed")).toBe(true);
    expect(canTransition("ready", "expired")).toBe(true);
    expect(canTransition("failed", "queued")).toBe(true);
    expect(canTransition("ready", "processing")).toBe(false);
    expect(canTransition("expired", "ready")).toBe(false);
    expect(canTransition("queued", "ready")).toBe(false);
  });

  it("classifies statuses", () => {
    expect(isActive("queued") && isActive("processing")).toBe(true);
    expect(isActive("ready")).toBe(false);
    expect(isTerminal("failed") && isTerminal("expired") && isTerminal("ready")).toBe(true);
    expect(STATUS_LABELS.processing).toBe("Preparing");
  });

  it("treats ready jobs past expiry as expired", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    expect(effectiveStatus("ready", "2026-01-01T11:59:59Z", now)).toBe("expired");
    expect(effectiveStatus("ready", "2026-01-01T12:30:00Z", now)).toBe("ready");
    expect(effectiveStatus("ready", null, now)).toBe("ready");
    expect(effectiveStatus("failed", "2026-01-01T11:00:00Z", now)).toBe("failed");
  });
});

describe("errors", () => {
  it("maps codes to HTTP statuses", () => {
    expect(new AppError("RATE_LIMITED", "x").status).toBe(429);
    expect(httpStatusFor("PRIVATE_CONTENT")).toBe(403);
    expect(httpStatusFor("EXPIRED")).toBe(410);
    expect(httpStatusFor("PROVIDER_NOT_CONFIGURED")).toBe(503);
  });

  it("hides unexpected errors behind INTERNAL", () => {
    const e = toAppError(new Error("ENOENT /secret/path/file"));
    expect(e.code).toBe("INTERNAL");
    expect(e.message).not.toContain("/secret");
    const t = toAppError(Object.assign(new Error("x"), { name: "TimeoutError" }));
    expect(t.code).toBe("TIMEOUT");
  });

  it("has copy for every code", () => {
    for (const code of ERROR_CODES) expect(ERROR_COPY[code].title.length).toBeGreaterThan(3);
    expect(isErrorCode("NOT_FOUND")).toBe(true);
    expect(isErrorCode("NOPE")).toBe(false);
    expect(copyFor("NOPE")).toEqual(ERROR_COPY.INTERNAL);
  });
});

const job = {
  id: "job12345",
  ticketNumber: 1,
  platform: "facebook",
  kind: "video",
  optionId: "source",
  captionFormat: null,
  formatLabel: "MP4 · Source quality",
  title: "T",
  thumbnailUrl: null,
  sourceUrl: "https://www.facebook.com/watch/?v=1",
  status: "queued",
  error: null,
  fileName: null,
  sizeBytes: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  expiresAt: null,
  downloadUrl: null,
};

function mockFetch(status: number, body: unknown) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}

describe("API client response validation", () => {
  afterEach(() => vi.restoreAllMocks());

  it("validates successful responses", async () => {
    mockFetch(202, { job });
    await expect(createDownload({ analysisId: "abcdefgh", kind: "video", optionId: "source" })).resolves.toMatchObject({ id: "job12345" });
    expect(downloadJobSchema.safeParse(job).success).toBe(true);
  });

  it("turns API errors into ApiError with code", async () => {
    mockFetch(403, { error: { code: "PRIVATE_CONTENT", message: "This video is private." } });
    await expect(analyze("https://youtu.be/dQw4w9WgXcQ")).rejects.toMatchObject({ code: "PRIVATE_CONTENT", status: 403 });
  });

  it("rejects malformed success payloads", async () => {
    mockFetch(200, { analysisId: "x", media: { title: 5 } });
    await expect(analyze("https://youtu.be/dQw4w9WgXcQ")).rejects.toMatchObject({ code: "INTERNAL" });
    expect(analysisResultSchema.safeParse({}).success).toBe(false);
  });

  it("maps unknown failures and network errors", async () => {
    mockFetch(429, "nope");
    await expect(listDownloads()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await listDownloads().catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe("NETWORK_ERROR");
  });
});
