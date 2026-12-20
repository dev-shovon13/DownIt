import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setAdapterForTests } from "@/lib/platforms";
import { AppError } from "@/lib/errors/app-error";
import {
  claimNextJob,
  expireDueJobs,
  getJob,
  listJobs,
  recoverStaleJobs,
  saveAnalysis,
  toPublicJob,
  getJobById,
} from "@/lib/jobs/repository";
import { clearHistory, createDownload, removeDownload } from "@/lib/jobs/service";
import { processJob, runCleanup } from "@/lib/jobs/runner";
import { getStorage, LocalFileStorage } from "@/lib/storage";
import { getDb } from "@/lib/db";
import { verifyFileToken } from "@/lib/security/signing";
import { fakeAdapter, sampleMedia, useTempEnv } from "./helpers";

const quiet = { info() {}, warn() {}, error() {} };

let env: ReturnType<typeof useTempEnv>;
beforeEach(() => {
  env = useTempEnv();
  setAdapterForTests("facebook", fakeAdapter());
});
afterEach(() => env.cleanup());

function newAnalysis(owner = "ownerA") {
  return saveAnalysis(owner, sampleMedia, 60);
}

describe("download job lifecycle", () => {
  it("queues, processes and delivers a file", async () => {
    const analysisId = newAnalysis();
    const { job, created } = createDownload({ ownerId: "ownerA", analysisId, kind: "video", optionId: "source", captionFormat: null });
    expect(created).toBe(true);
    expect(job.status).toBe("queued");
    expect(job.ticket_no).toBe(1);

    const claimed = claimNextJob("w1");
    expect(claimed?.id).toBe(job.id);
    expect(claimed?.status).toBe("processing");
    expect(claimNextJob("w2")).toBeNull(); // nothing left to claim

    await processJob(claimed!, quiet);
    const ready = getJob("ownerA", job.id)!;
    expect(ready.status).toBe("ready");
    expect(ready.file_name).toBe("Studio session take 2.mp4");
    expect(ready.mime).toBe("video/mp4");
    expect(ready.size_bytes).toBe("fake-mp4-bytes".length);

    const file = await getStorage().open(ready.file_key!);
    expect(file?.sizeBytes).toBe(14);
    const chunks: Buffer[] = [];
    for await (const c of file!.stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("fake-mp4-bytes");

    const pub = toPublicJob(ready);
    expect(pub.status).toBe("ready");
    expect(pub.downloadUrl).toMatch(new RegExp(`^/api/files/${job.id}\\?t=`));
    expect(JSON.stringify(pub)).not.toContain(ready.file_key!); // storage keys never leak
    const token = new URL(pub.downloadUrl!, "http://x").searchParams.get("t")!;
    expect(verifyFileToken(job.id, token)).toBe(true);
  });

  it("produces caption files in the requested format", async () => {
    const analysisId = newAnalysis();
    const { job } = createDownload({ ownerId: "ownerA", analysisId, kind: "caption", optionId: "en_US", captionFormat: "vtt" });
    await processJob(claimNextJob("w")!, quiet);
    const row = getJob("ownerA", job.id)!;
    expect(row.status).toBe("ready");
    expect(row.file_name).toBe("Studio session take 2.vtt");
    expect(row.format_label).toBe("VTT · English");
  });

  it("rejects options the analysis did not offer", () => {
    const analysisId = newAnalysis();
    expect(() => createDownload({ ownerId: "ownerA", analysisId, kind: "video", optionId: "1080p", captionFormat: null })).toThrow(
      expect.objectContaining({ code: "FORMAT_UNAVAILABLE" }),
    );
    expect(() => createDownload({ ownerId: "ownerA", analysisId, kind: "caption", optionId: "xx", captionFormat: "srt" })).toThrow(
      expect.objectContaining({ code: "CAPTIONS_UNAVAILABLE" }),
    );
    expect(() => createDownload({ ownerId: "ownerB", analysisId, kind: "video", optionId: "source", captionFormat: null })).toThrow(
      expect.objectContaining({ code: "ANALYSIS_EXPIRED" }),
    );
  });

  it("reuses an equivalent in-flight job instead of duplicating it", () => {
    const analysisId = newAnalysis();
    const first = createDownload({ ownerId: "ownerA", analysisId, kind: "video", optionId: "source", captionFormat: null });
    const second = createDownload({ ownerId: "ownerA", analysisId, kind: "video", optionId: "source", captionFormat: null });
    expect(second.created).toBe(false);
    expect(second.job.id).toBe(first.job.id);
  });

  it("records failures with safe messages and allows retry", async () => {
    setAdapterForTests(
      "facebook",
      fakeAdapter({
        produce: async () => {
          throw new AppError("RESTRICTED", "The connected account isn't permitted.");
        },
      }),
    );
    const { job } = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "video", optionId: "source", captionFormat: null });
    await processJob(claimNextJob("w")!, quiet);
    let row = getJob("ownerA", job.id)!;
    expect(row.status).toBe("failed");
    expect(row.error_code).toBe("RESTRICTED");

    setAdapterForTests(
      "facebook",
      fakeAdapter({
        produce: async () => {
          throw new Error("ECONNRESET at /internal/path");
        },
      }),
    );
    const { job: job2 } = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "caption", optionId: "en_US", captionFormat: "srt" });
    await processJob(claimNextJob("w")!, quiet);
    row = getJob("ownerA", job2.id)!;
    expect(row.error_code).toBe("PROCESSING_FAILED");
    expect(row.error_message).not.toContain("/internal");
  });

  it("refuses files with an unexpected MIME type or above the size limit", async () => {
    setAdapterForTests(
      "facebook",
      fakeAdapter({ produce: async () => ({ type: "stream", stream: Readable.from([Buffer.from("<html>")]), mime: "text/html" }) }),
    );
    const { job } = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "video", optionId: "source", captionFormat: null });
    await processJob(claimNextJob("w")!, quiet);
    expect(getJob("ownerA", job.id)!.status).toBe("failed");

    process.env.MAX_FILE_SIZE_MB = "1";
    const { resetConfigForTests } = await import("@/lib/config");
    resetConfigForTests();
    setAdapterForTests(
      "facebook",
      fakeAdapter({ produce: async () => ({ type: "stream", stream: Readable.from([Buffer.alloc(1024 * 1024 + 10)]), mime: "video/mp4" }) }),
    );
    const { job: big } = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "video", optionId: "source", captionFormat: null });
    await processJob(claimNextJob("w")!, quiet);
    const row = getJob("ownerA", big.id)!;
    expect(row.status).toBe("failed");
    expect(row.error_code).toBe("FILE_TOO_LARGE");
    delete process.env.MAX_FILE_SIZE_MB;
  });

  it("expires files and deletes them from storage", async () => {
    const { job } = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "video", optionId: "source", captionFormat: null });
    await processJob(claimNextJob("w")!, quiet);
    const ready = getJob("ownerA", job.id)!;
    const filePath = path.join(env.dir, "files", ready.file_key!);
    expect(fs.existsSync(filePath)).toBe(true);

    // Before the sweep runs, the API already reports it as expired.
    expect(toPublicJob(ready, ready.expires_at! + 1).status).toBe("expired");
    expect(toPublicJob(ready, ready.expires_at! + 1).downloadUrl).toBeNull();

    const keys = expireDueJobs(ready.expires_at! + 1);
    expect(keys).toEqual([ready.file_key]);
    for (const k of keys) await getStorage().delete(k);
    expect(fs.existsSync(filePath)).toBe(false);
    expect(getJob("ownerA", job.id)!.status).toBe("expired");
  });

  it("runs cleanup end to end", async () => {
    const { job } = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "video", optionId: "source", captionFormat: null });
    await processJob(claimNextJob("w")!, quiet);
    getDb().prepare("UPDATE jobs SET expires_at = ? WHERE id = ?").run(Date.now() - 1000, job.id);
    await runCleanup(quiet);
    const row = getJobById(job.id)!;
    expect(row.status).toBe("expired");
    expect(row.file_key).toBeNull();
  });

  it("recovers jobs whose worker died", () => {
    const { job } = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "video", optionId: "source", captionFormat: null });
    claimNextJob("dead-worker");
    getDb().prepare("UPDATE jobs SET locked_at = ? WHERE id = ?").run(Date.now() - 60 * 60_000, job.id);
    expect(recoverStaleJobs(30 * 60_000)).toBe(1);
    expect(getJob("ownerA", job.id)!.status).toBe("queued");
  });
});

describe("history ownership", () => {
  it("never exposes another browser's jobs", async () => {
    createDownload({ ownerId: "ownerA", analysisId: newAnalysis("ownerA"), kind: "video", optionId: "source", captionFormat: null });
    const { job: bJob } = createDownload({ ownerId: "ownerB", analysisId: newAnalysis("ownerB"), kind: "video", optionId: "source", captionFormat: null });
    expect(listJobs("ownerA")).toHaveLength(1);
    expect(getJob("ownerA", bJob.id)).toBeNull();
    expect(await removeDownload("ownerA", bJob.id)).toBe(false);
    expect(getJob("ownerB", bJob.id)).not.toBeNull();
    expect(createDownload({ ownerId: "ownerB", analysisId: newAnalysis("ownerB"), kind: "caption", optionId: "en_US", captionFormat: "srt" }).job.ticket_no).toBe(2);
  });

  it("removes items and clears history with their files", async () => {
    const a1 = createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "video", optionId: "source", captionFormat: null }).job;
    await processJob(claimNextJob("w")!, quiet);
    createDownload({ ownerId: "ownerA", analysisId: newAnalysis(), kind: "caption", optionId: "en_US", captionFormat: "srt" });
    const key = getJob("ownerA", a1.id)!.file_key!;
    expect(await removeDownload("ownerA", a1.id)).toBe(true);
    expect(await getStorage().open(key)).toBeNull();
    expect(listJobs("ownerA")).toHaveLength(1);
    await clearHistory("ownerA");
    expect(listJobs("ownerA")).toHaveLength(0);
  });
});

describe("local storage safety", () => {
  it("rejects keys that could escape the storage root", async () => {
    const storage = new LocalFileStorage(path.join(env.dir, "s2"));
    await expect(storage.open("../../etc/passwd")).rejects.toThrow();
    await expect(storage.open("..")).rejects.toThrow();
    await storage.delete("../secret"); // silently ignored
    await expect(storage.adopt(path.join(env.dir, "outside.mp3"), 100)).rejects.toThrow();
  });
});
