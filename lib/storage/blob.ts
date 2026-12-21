/**
 * File storage in Vercel Blob, for serverless hosting where the local disk
 * (/tmp) belongs to one short-lived function instance.
 *
 * Files are stored with public access under an unguessable 128-bit folder
 * (`downit/<random>/<file name>`), so the folder can't be found by listing or
 * guessing. Browsers still only get there through /api/files, which checks the
 * owner cookie, the signed link and the expiry first, then redirects. The file
 * is deleted when the job expires or is removed (runCleanup, the daily cron).
 *
 * Tools such as yt-dlp and FFmpeg still need a real disk, so scratch files live
 * in /tmp and are uploaded when adopted.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import { PassThrough, Transform, type Readable } from "node:stream";
import { del, getDownloadUrl, list, put } from "@vercel/blob";
import { AppError } from "@/lib/errors/app-error";
import type { FileMeta, FileStorage, StoredFile } from "./index";

const PREFIX = "downit/";
/** Files above this go up in parallel parts, which also retries failed parts. */
const MULTIPART_FROM = 32 * 1024 * 1024;

const tooLarge = () => new AppError("FILE_TOO_LARGE", "The file is larger than the configured limit.");

const MAX_NAME_BYTES = 160;

/**
 * Keeps a file name safe as the last segment of a blob path, and short in
 * bytes (titles in Bengali and other scripts take 3 bytes a character): the
 * start of the title and the extension survive.
 */
export function blobFileName(name: string | undefined): string {
  const cleaned = (name ?? "").replace(/[/\\?#%*:|"<>\u0000-\u001f]/g, "_").trim() || "file";
  const dot = cleaned.lastIndexOf(".");
  const ext = dot > 0 && cleaned.length - dot <= 6 ? cleaned.slice(dot) : "";
  let base = ext ? cleaned.slice(0, dot) : cleaned;
  while (Buffer.byteLength(base + ext) > MAX_NAME_BYTES) base = Array.from(base).slice(0, -1).join("");
  return (base.trim() || "file") + ext;
}

export class BlobFileStorage implements FileStorage {
  private readonly scratch: string;
  private readonly auth: { token?: string };

  constructor(
    scratchDir: string,
    /** Null: the SDK authenticates with Vercel's OIDC token and BLOB_STORE_ID. */
    token: string | null,
  ) {
    this.auth = token ? { token } : {};
    this.scratch = path.resolve(scratchDir);
    fs.mkdirSync(this.scratch, { recursive: true });
  }

  private pathname(meta?: FileMeta): string {
    return `${PREFIX}${crypto.randomBytes(16).toString("hex")}/${blobFileName(meta?.name)}`;
  }

  private async upload(body: Buffer | Readable, size: number | null, meta?: FileMeta): Promise<string> {
    const result = await put(this.pathname(meta), body, {
      access: "public",
      ...this.auth,
      contentType: meta?.mime,
      addRandomSuffix: false,
      // Short CDN caching, so a deleted file stops being served soon after.
      cacheControlMaxAge: 60,
      multipart: size === null || size > MULTIPART_FROM,
    });
    return result.url;
  }

  async put(source: Readable, maxBytes: number, meta?: FileMeta): Promise<StoredFile> {
    let total = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        total += chunk.length;
        if (total > maxBytes) cb(tooLarge());
        else cb(null, chunk);
      },
    });
    const body = new PassThrough();
    const piping = pipeline(source, counter, body);
    const [piped, uploaded] = await Promise.allSettled([piping, this.upload(body, null, meta)]);
    // A size-limit error explains an aborted upload better than the upload's own error.
    if (piped.status === "rejected") {
      if (uploaded.status === "fulfilled") await this.delete(uploaded.value);
      throw piped.reason;
    }
    if (uploaded.status === "rejected") throw uploaded.reason;
    return { key: uploaded.value, sizeBytes: total };
  }

  async putBuffer(data: Buffer, maxBytes: number, meta?: FileMeta): Promise<StoredFile> {
    if (data.length > maxBytes) throw tooLarge();
    return { key: await this.upload(data, data.length, meta), sizeBytes: data.length };
  }

  /** Blob files are downloaded straight from Blob (see directDownloadUrl), never streamed through here. */
  async open(): Promise<null> {
    return null;
  }

  async delete(key: string): Promise<void> {
    if (!key.startsWith("https://")) return;
    try {
      await del(key, this.auth);
    } catch {
      // Already gone, or Blob is briefly unavailable: the orphan sweep retries later.
    }
  }

  scratchPath(extension: string): string {
    const ext = extension.replace(/[^a-z0-9]/gi, "").slice(0, 8);
    return path.join(/*turbopackIgnore: true*/ this.scratch, `${crypto.randomBytes(16).toString("hex")}.${ext}`);
  }

  async adopt(scratch: string, maxBytes: number, meta?: FileMeta): Promise<StoredFile> {
    const resolved = path.resolve(scratch);
    if (path.dirname(resolved) !== this.scratch) throw new AppError("FORBIDDEN", "Invalid scratch path.");
    try {
      const { size } = await fsp.stat(resolved);
      if (size > maxBytes) throw tooLarge();
      const key = await this.upload(fs.createReadStream(resolved), size, meta);
      return { key, sizeBytes: size };
    } finally {
      await fsp.rm(resolved, { force: true });
    }
  }

  directDownloadUrl(key: string): string | null {
    return key.startsWith("https://") ? getDownloadUrl(key) : null;
  }

  async sweepOrphans(liveKeys: Set<string>, olderThanMs: number): Promise<number> {
    const cutoff = Date.now() - olderThanMs;
    let removed = 0;
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: PREFIX, cursor, limit: 1000, ...this.auth });
      const stale = page.blobs
        .filter((b) => !liveKeys.has(b.url) && new Date(b.uploadedAt).getTime() < cutoff)
        .map((b) => b.url);
      if (stale.length) {
        await del(stale, this.auth);
        removed += stale.length;
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);

    for (const name of await fsp.readdir(this.scratch).catch(() => [] as string[])) {
      const full = path.join(this.scratch, name);
      try {
        const stat = await fsp.stat(full);
        if (stat.isFile() && stat.mtimeMs < cutoff) {
          await fsp.rm(full, { force: true });
          removed++;
        }
      } catch {
        /* raced with another sweeper */
      }
    }
    return removed;
  }
}
