/**
 * Serverless (Vercel) mode: Postgres instead of SQLite (run here on PGlite,
 * Postgres compiled to WebAssembly), Blob storage instead of the disk, and
 * jobs that run after the response instead of in a worker.
 */
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));

// `after()` only works inside a real request; collect the callbacks and run them by hand.
const pendingAfter: Array<() => Promise<unknown>> = [];
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => void pendingAfter.push(fn),
}));

const blobCalls = { put: [] as Array<{ pathname: string; options: Record<string, unknown>; bytes: number }>, del: [] as string[] };
vi.mock("@vercel/blob", () => ({
  put: vi.fn(async (pathname: string, body: unknown, options: Record<string, unknown>) => {
    let bytes = 0;
    if (Buffer.isBuffer(body)) bytes = body.length;
    else for await (const chunk of body as Readable) bytes += (chunk as Buffer).length;
    blobCalls.put.push({ pathname, options, bytes });
    return { url: `https://store.public.blob.vercel-storage.com/${pathname}` };
  }),
  del: vi.fn(async (urls: string | string[]) => void blobCalls.del.push(...[urls].flat())),
  list: vi.fn(async () => ({ blobs: [], hasMore: false })),
  getDownloadUrl: (url: string) => `${url}?download=1`,
}));

import { NextRequest } from "next/server";
import { POST as analyzePOST } from "@/app/api/analyze/route";
import { POST as createPOST } from "@/app/api/downloads/route";
import { GET as jobGET } from "@/app/api/downloads/[id]/route";
import { GET as fileGET } from "@/app/api/files/[id]/route";
import { getSql, pgSql, setSqlForTests, toPgPlaceholders, type PgClient, type Sql } from "@/lib/db";
import {
  claimJob,
  createJob,
  expireDueJobs,
  listIdleQueuedJobs,
  purgeOld,
  recoverStaleJobs,
  saveAnalysis,
} from "@/lib/jobs/repository";
import { OWNER_COOKIE } from "@/lib/security/request";
import { sign } from "@/lib/security/signing";
import { createDownload } from "@/lib/jobs/service";
import { runJob } from "@/lib/jobs/runner";
import { shouldEmbedWorker } from "@/lib/jobs/embedded";
import { isServerless } from "@/lib/runtime";
import { getConfig, resetConfigForTests } from "@/lib/config";
import { getStorage, setStorageForTests } from "@/lib/storage";
import { BlobFileStorage, blobFileName } from "@/lib/storage/blob";
import { setAdapterForTests } from "@/lib/platforms";
import { fakeAdapter, sampleMedia, useTempEnv } from "./helpers";

const quiet = { info() {}, warn() {}, error() {} };
const BASE = "http://localhost:3000";
const params = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const post = (p: string, body: unknown) =>
  new NextRequest(`${BASE}${p}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000" },
    body: JSON.stringify(body),
  });

let env: ReturnType<typeof useTempEnv>;
let pglite: PGlite;
let sql: Sql;

// One in-memory Postgres for the file (it takes seconds to start); tables are recreated per test.
beforeAll(async () => {
  pglite = new PGlite();
});
afterAll(async () => {
  await pglite.close();
});

beforeEach(async () => {
  jar.clear();
  pendingAfter.length = 0;
  blobCalls.put.length = 0;
  blobCalls.del.length = 0;
  env = useTempEnv();
  await pglite.exec("DROP TABLE IF EXISTS jobs; DROP TABLE IF EXISTS analyses;");
  const client: PgClient = {
    query: (text, values) => pglite.query(text, values ?? []),
    exec: (text) => pglite.exec(text),
  };
  sql = pgSql(client);
  setSqlForTests(sql);
  setAdapterForTests("facebook", fakeAdapter());
});

afterEach(async () => {
  delete process.env.VERCEL;
  delete process.env.DATABASE_URL;
  delete process.env.BLOB_STORE_ID;
  resetConfigForTests();
  setSqlForTests(null);
  env.cleanup();
});

async function runPendingAfter() {
  while (pendingAfter.length) await pendingAfter.shift()!();
}

describe("runtime detection", () => {
  it("treats Vercel and Lambda as serverless, and never embeds the worker there", () => {
    expect(isServerless({ VERCEL: "1" })).toBe(true);
    expect(isServerless({ AWS_LAMBDA_FUNCTION_NAME: "f" })).toBe(true);
    expect(isServerless({})).toBe(false);
    expect(shouldEmbedWorker({ VERCEL: "1", DOWNIT_EMBEDDED_WORKER: "1", NODE_ENV: "development" })).toBe(false);
    expect(shouldEmbedWorker({ NODE_ENV: "development" })).toBe(true);
  });

  it("uses /tmp and serverless limits on Vercel", () => {
    delete process.env.DATA_DIR;
    process.env.VERCEL = "1";
    resetConfigForTests();
    const config = getConfig();
    expect(config.dataDir).toBe(path.resolve("/tmp/downit"));
    expect(config.jobStaleMinutes).toBe(6);
    expect(config.trustProxy).toBe(true);
    expect(config.downloadTimeoutMs).toBeLessThan(300_000);
  });

  it("explains a missing database or Blob store on Vercel instead of using the disk", () => {
    setSqlForTests(null);
    process.env.VERCEL = "1";
    resetConfigForTests();
    setStorageForTests(null);
    expect(() => getSql()).toThrow(/DATABASE_URL is not set/);
    expect(() => getStorage()).toThrow(/No Blob store is connected/);
    process.env.BLOB_STORE_ID = "store_123";
    resetConfigForTests();
    expect(getStorage()).toBeInstanceOf(BlobFileStorage);
  });
});

describe("Postgres job store", () => {
  it("rewrites placeholders", () => {
    expect(toPgPlaceholders("a = ? AND b IN (?, ?)")).toBe("a = $1 AND b IN ($2, $3)");
  });

  it("numbers tickets per owner and claims each job once", async () => {
    const analysisId = await saveAnalysis("ownerA", sampleMedia, 60);
    const first = await createDownload({ ownerId: "ownerA", analysisId, kind: "video", optionId: "source", captionFormat: null });
    const second = await createDownload({ ownerId: "ownerA", analysisId, kind: "caption", optionId: "en_US", captionFormat: "srt" });
    expect([first.job.ticket_no, second.job.ticket_no]).toEqual([1, 2]);
    expect(typeof first.job.created_at).toBe("number"); // BIGINT comes back as a JS number

    const again = await createDownload({ ownerId: "ownerA", analysisId, kind: "video", optionId: "source", captionFormat: null });
    expect(again.created).toBe(false);

    expect((await claimJob(first.job.id, "a"))?.status).toBe("processing");
    expect(await claimJob(first.job.id, "b")).toBeNull();
  });

  it("expires, recovers and purges like the SQLite store", async () => {
    const media = { ...sampleMedia };
    const job = await createJob({ ownerId: "o", analysisId: "a", media, kind: "video", optionId: "source", captionFormat: null, formatLabel: "MP4" });
    await claimJob(job.id, "w");
    await sql.run(`UPDATE jobs SET status = 'ready', file_key = 'https://blob/x', expires_at = ? WHERE id = ?`, [Date.now() - 1, job.id]);
    expect(await expireDueJobs()).toEqual(["https://blob/x"]);
    expect(await expireDueJobs()).toEqual([]);

    const stuck = await createJob({ ownerId: "o", analysisId: "a", media, kind: "caption", optionId: "en_US", captionFormat: "srt", formatLabel: "SRT" });
    await claimJob(stuck.id, "dead");
    await sql.run(`UPDATE jobs SET locked_at = ? WHERE id = ?`, [Date.now() - 60 * 60_000, stuck.id]);
    expect(await recoverStaleJobs(6 * 60_000)).toBe(1);
    expect(await listIdleQueuedJobs(0, Date.now() + 1)).toEqual([stuck.id]);

    await sql.run(`UPDATE jobs SET created_at = 0`);
    await sql.run(`UPDATE jobs SET status = 'failed' WHERE id = ?`, [stuck.id]);
    expect(await purgeOld(7)).toEqual([]);
    expect(await sql.all(`SELECT id FROM jobs`)).toEqual([]);
  });
});

describe("Blob storage", () => {
  const scratch = () => path.join(env.dir, "scratch");

  it("uploads under an unguessable folder with the download name, and enforces the size limit", async () => {
    const storage = new BlobFileStorage(scratch(), "tok");
    const stored = await storage.put(Readable.from([Buffer.from("hello")]), 100, { name: "Clip: take/2.mp4", mime: "video/mp4" });
    expect(stored.sizeBytes).toBe(5);
    expect(blobCalls.put[0].pathname).toMatch(/^downit\/[0-9a-f]{32}\/Clip_ take_2\.mp4$/);
    expect(blobCalls.put[0].options).toMatchObject({ access: "public", contentType: "video/mp4", addRandomSuffix: false, token: "tok" });
    expect(storage.directDownloadUrl(stored.key)).toBe(`${stored.key}?download=1`);

    await expect(storage.put(Readable.from([Buffer.alloc(200)]), 100)).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    await expect(storage.putBuffer(Buffer.alloc(200), 100)).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });

  it("keeps long non-Latin names short in bytes, with their start and extension", () => {
    const name = blobFileName(`${"চল্লিশ বছর ধরে ".repeat(20)}.mp4`);
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(160);
    expect(name.startsWith("চল্লিশ বছর")).toBe(true);
    expect(name.endsWith(".mp4")).toBe(true);
    expect(blobFileName(undefined)).toBe("file");
  });

  it("uploads scratch files and removes them locally, refusing paths outside scratch", async () => {
    const storage = new BlobFileStorage(scratch(), null);
    const file = storage.scratchPath("mp3");
    fs.writeFileSync(file, "abc");
    const stored = await storage.adopt(file, 100, { name: "a.mp3", mime: "audio/mpeg" });
    expect(stored.sizeBytes).toBe(3);
    expect(fs.existsSync(file)).toBe(false);
    expect(blobCalls.put.at(-1)!.options.token).toBeUndefined(); // OIDC + BLOB_STORE_ID
    await expect(storage.adopt(path.join(env.dir, "outside.mp3"), 100)).rejects.toThrow();

    await storage.delete(stored.key);
    await storage.delete("not-a-url");
    expect(blobCalls.del).toEqual([stored.key]);
  });
});

describe("serverless request flow", () => {
  it("runs the job after the response and redirects the download to Blob", async () => {
    process.env.VERCEL = "1";
    resetConfigForTests();
    setStorageForTests(new BlobFileStorage(path.join(env.dir, "scratch"), "tok"));

    const analysis = await analyzePOST(post("/api/analyze", { url: "https://www.facebook.com/watch/?v=10153231379946729" }));
    const { analysisId } = await analysis.json();
    const created = await createPOST(post("/api/downloads", { analysisId, kind: "video", optionId: "source" }));
    expect(created.status).toBe(202);
    const { job } = await created.json();
    expect(job.status).toBe("queued");
    expect(pendingAfter).toHaveLength(1);

    await runPendingAfter();

    const polled = (await (await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id))).json()).job;
    expect(polled.status).toBe("ready");
    const file = await fileGET(new NextRequest(`${BASE}${polled.downloadUrl}`), params(job.id));
    expect(file.status).toBe(302);
    expect(file.headers.get("location")).toMatch(
      /^https:\/\/store\.public\.blob\.vercel-storage\.com\/downit\/[0-9a-f]{32}\/Studio session take 2\.mp4\?download=1$/,
    );
    expect(file.headers.get("cache-control")).toContain("no-store");
  });

  it("runs a queued job whose trigger was lost when its status is polled", async () => {
    process.env.VERCEL = "1";
    resetConfigForTests();
    setStorageForTests(new BlobFileStorage(path.join(env.dir, "scratch"), "tok"));
    const owner = "ownerA".padEnd(22, "x");
    const analysisId = await saveAnalysis(owner, sampleMedia, 60);
    const { job } = await createDownload({ ownerId: owner, analysisId, kind: "video", optionId: "source", captionFormat: null });
    await sql.run(`UPDATE jobs SET updated_at = ? WHERE id = ?`, [Date.now() - 60_000, job.id]);
    jar.set(OWNER_COOKIE, sign(owner)); // the browser that owns it polls

    const res = await jobGET(new NextRequest(`${BASE}/api/downloads/${job.id}`), params(job.id));
    expect((await res.json()).job.status).toBe("queued");
    await runPendingAfter();
    expect((await sql.get<{ status: string }>(`SELECT status FROM jobs WHERE id = ?`, [job.id]))?.status).toBe("ready");
    expect(await runJob(job.id, "late", quiet)).toBe(false); // already done: not run twice
  });
});
