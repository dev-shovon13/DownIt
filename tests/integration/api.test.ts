import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Route handlers read cookies through next/headers; back it with a simple jar.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));

import { NextRequest } from "next/server";
import { POST as analyzePOST } from "@/app/api/analyze/route";
import { GET as listGET, POST as createPOST, DELETE as clearDELETE } from "@/app/api/downloads/route";
import { GET as jobGET, DELETE as jobDELETE, POST as jobRetry } from "@/app/api/downloads/[id]/route";
import { GET as fileGET } from "@/app/api/files/[id]/route";
import { setAdapterForTests } from "@/lib/platforms";
import { claimNextJob } from "@/lib/jobs/repository";
import { processJob } from "@/lib/jobs/runner";
import { getDb } from "@/lib/db";
import { OWNER_COOKIE } from "@/lib/security/request";
import { AppError } from "@/lib/errors/app-error";
import { fakeAdapter, useTempEnv } from "./helpers";

const quiet = { info() {}, warn() {}, error() {} };
const BASE = "http://localhost:3000";

function post(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

let env: ReturnType<typeof useTempEnv>;
beforeEach(() => {
  jar.clear();
  env = useTempEnv();
  process.env.RATE_LIMIT_ANALYZE_PER_MIN = "1000";
  setAdapterForTests("facebook", fakeAdapter());
});
afterEach(() => env.cleanup());

async function analyzeOk() {
  const res = await analyzePOST(post("/api/analyze", { url: "https://www.facebook.com/watch/?v=10153231379946729" }));
  expect(res.status).toBe(200);
  return (await res.json()) as { analysisId: string; media: { title: string } };
}

describe("POST /api/analyze", () => {
  it("returns media from the adapter and issues an owner cookie", async () => {
    const body = await analyzeOk();
    expect(body.media.title).toBe("Studio session / take 2");
    expect(body.analysisId).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(jar.get(OWNER_COOKIE)).toMatch(/\./);
  });

  it("validates input on the server", async () => {
    let res = await analyzePOST(post("/api/analyze", { url: "https://vimeo.com/1" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("UNSUPPORTED_PLATFORM");
    res = await analyzePOST(post("/api/analyze", { url: "nope" }));
    expect((await res.json()).error.code).toBe("INVALID_URL");
    res = await analyzePOST(post("/api/analyze", "{not json"));
    expect(res.status).toBe(400);
    res = await analyzePOST(post("/api/analyze", { url: "x".repeat(5000) }));
    expect(res.status).toBe(400);
  });

  it("maps provider errors and never leaks internals", async () => {
    setAdapterForTests("facebook", fakeAdapter({ analyze: async () => { throw new AppError("PRIVATE_CONTENT", "This video is private."); } }));
    let res = await analyzePOST(post("/api/analyze", { url: "https://fb.watch/abcdef/" }));
    expect(res.status).toBe(403);
    setAdapterForTests("facebook", fakeAdapter({ analyze: async () => { throw new Error("db at C:/secret failed"); } }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    res = await analyzePOST(post("/api/analyze", { url: "https://fb.watch/abcdef/" }));
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("rejects cross-origin requests", async () => {
    const res = await analyzePOST(post("/api/analyze", { url: "https://fb.watch/abcdef/" }, { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
  });

  it("rate limits", async () => {
    process.env.RATE_LIMIT_ANALYZE_PER_MIN = "2";
    const { resetConfigForTests } = await import("@/lib/config");
    resetConfigForTests();
    // A fresh limiter name is used per process; send enough to exceed any prior window.
    let last: Response | null = null;
    for (let i = 0; i < 1005; i++) {
      last = await analyzePOST(post("/api/analyze", { url: "https://vimeo.com/1" }, { "x-test": String(i) }));
      if (last.status === 429) break;
    }
    expect(last!.status).toBe(429);
    expect(last!.headers.get("retry-after")).toMatch(/^\d+$/);
  });
});

describe("downloads API", () => {
  it("creates, polls, lists, delivers and removes a job", async () => {
    const { analysisId } = await analyzeOk();
    let res = await createPOST(post("/api/downloads", { analysisId, kind: "video", optionId: "source" }));
    expect(res.status).toBe(202);
    const { job } = await res.json();
    expect(job).toMatchObject({ status: "queued", ticketNumber: 1, optionId: "source", downloadUrl: null });

    res = await createPOST(post("/api/downloads", { analysisId, kind: "video", optionId: "source" }));
    expect(res.status).toBe(200); // reused, not duplicated

    await processJob((await claimNextJob("w"))!, quiet);

    res = await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id));
    const polled = (await res.json()).job;
    expect(polled.status).toBe("ready");
    expect(polled.downloadUrl).toContain(`/api/files/${job.id}?t=`);

    res = await listGET();
    expect((await res.json()).jobs).toHaveLength(1);

    res = await fileGET(new NextRequest(`${BASE}${polled.downloadUrl}`), params(job.id));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("video/mp4");
    expect(res.headers.get("content-disposition")).toContain('attachment; filename="Studio session take 2.mp4"');
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe("fake-mp4-bytes");

    res = await fileGET(new NextRequest(`${BASE}/api/files/${job.id}?t=bad.token`), params(job.id));
    expect(res.status).toBe(403);

    res = await jobDELETE(new NextRequest(`${BASE}/api/downloads/${job.id}`, { method: "DELETE" }), params(job.id));
    expect(res.status).toBe(200);
    res = await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id));
    expect(res.status).toBe(404);
  });

  it("rejects forged options and malformed bodies", async () => {
    const { analysisId } = await analyzeOk();
    let res = await createPOST(post("/api/downloads", { analysisId, kind: "video", optionId: "2160p" }));
    expect((await res.json()).error.code).toBe("FORMAT_UNAVAILABLE");
    res = await createPOST(post("/api/downloads", { analysisId, kind: "exe", optionId: "x" }));
    expect(res.status).toBe(400);
    res = await createPOST(post("/api/downloads", { analysisId: "../../x", kind: "video", optionId: "source" }));
    expect(res.status).toBe(400);
  });

  it("reports expired files with 410", async () => {
    const { analysisId } = await analyzeOk();
    const { job } = await (await createPOST(post("/api/downloads", { analysisId, kind: "video", optionId: "source" }))).json();
    await processJob((await claimNextJob("w"))!, quiet);
    const { job: ready } = await (await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id))).json();
    getDb().prepare("UPDATE jobs SET expires_at = ? WHERE id = ?").run(Date.now() - 1, job.id);
    const res = await fileGET(new NextRequest(`${BASE}${ready.downloadUrl}`), params(job.id));
    expect(res.status).toBe(410);
    expect((await res.json()).error.code).toBe("EXPIRED");
    const polled = (await (await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id))).json()).job;
    expect(polled.status).toBe("expired");
  });

  it("hides jobs from other browsers, including file delivery", async () => {
    const { analysisId } = await analyzeOk();
    const { job } = await (await createPOST(post("/api/downloads", { analysisId, kind: "video", optionId: "source" }))).json();
    await processJob((await claimNextJob("w"))!, quiet);
    const { job: ready } = await (await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id))).json();

    jar.clear(); // a different browser
    expect((await (await listGET()).json()).jobs).toEqual([]);
    expect((await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id))).status).toBe(404);
    expect((await fileGET(new NextRequest(`${BASE}${ready.downloadUrl}`), params(job.id))).status).toBe(404);
  });

  it("retries failed jobs and clears history", async () => {
    setAdapterForTests("facebook", fakeAdapter({ produce: async () => { throw new AppError("PROVIDER_ERROR", "Temporary."); } }));
    const { analysisId } = await analyzeOk();
    const { job } = await (await createPOST(post("/api/downloads", { analysisId, kind: "video", optionId: "source" }))).json();
    await processJob((await claimNextJob("w"))!, quiet);
    let res = await jobRetry(post(`/api/downloads/${job.id}`), params(job.id));
    expect(res.status).toBe(202);
    expect((await res.json()).job.status).toBe("queued");
    res = await jobRetry(post(`/api/downloads/${job.id}`), params(job.id));
    expect(res.status).toBe(400); // only failed jobs can be retried

    res = await clearDELETE(new NextRequest(`${BASE}/api/downloads`, { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect((await (await listGET()).json()).jobs).toEqual([]);
  });
});
