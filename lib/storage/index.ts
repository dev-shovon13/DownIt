/**
 * Temporary file storage. Keys are server-generated: user input never becomes
 * part of a filesystem path. LocalFileStorage keeps files on this host's disk;
 * BlobFileStorage (lib/storage/blob.ts) keeps them in Vercel Blob, for
 * serverless hosting where the disk doesn't outlive the request.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Transform, type Readable } from "node:stream";
import { getConfig } from "@/lib/config";
import { AppError } from "@/lib/errors/app-error";
import { isServerless } from "@/lib/runtime";
import { BlobFileStorage } from "./blob";

export interface StoredFile {
  key: string;
  sizeBytes: number;
}

/** What the file will be downloaded as. Remote stores serve it with this name and type. */
export interface FileMeta {
  name: string;
  mime: string;
}

export interface FileStorage {
  /** Streams `source` into storage, aborting past `maxBytes`. */
  put(source: Readable, maxBytes: number, meta?: FileMeta): Promise<StoredFile>;
  putBuffer(data: Buffer, maxBytes: number, meta?: FileMeta): Promise<StoredFile>;
  open(key: string): Promise<{ stream: Readable; sizeBytes: number } | null>;
  delete(key: string): Promise<void>;
  /** Creates a scratch file path for tools such as FFmpeg; caller deletes it. */
  scratchPath(extension: string): string;
  /** Adopts a scratch file as a stored file. */
  adopt(scratch: string, maxBytes: number, meta?: FileMeta): Promise<StoredFile>;
  /**
   * A URL the browser can download the file from directly, when the store
   * serves files itself. The file route redirects there after its checks
   * instead of streaming the bytes through the server.
   */
  directDownloadUrl?(key: string): string | null;
  /** Removes stored files that no live record references. */
  sweepOrphans(liveKeys: Set<string>, olderThanMs: number): Promise<number>;
}

const KEY = /^[0-9a-f]{32}$/;

export function sizeLimiter(maxBytes: number): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > maxBytes) {
        cb(new AppError("FILE_TOO_LARGE", "The file is larger than the configured limit."));
      } else cb(null, chunk);
    },
  });
}

export class LocalFileStorage implements FileStorage {
  private readonly root: string;
  private readonly scratch: string;

  constructor(root: string) {
    this.root = path.resolve(root);
    this.scratch = path.join(this.root, ".scratch");
    fs.mkdirSync(this.scratch, { recursive: true });
  }

  private pathFor(key: string): string {
    if (!KEY.test(key)) throw new AppError("FORBIDDEN", "Invalid file key.");
    const full = path.resolve(this.root, key);
    if (path.dirname(full) !== this.root) throw new AppError("FORBIDDEN", "Invalid file key.");
    return full;
  }

  private newKey(): string {
    return crypto.randomBytes(16).toString("hex");
  }

  async put(source: Readable, maxBytes: number): Promise<StoredFile> {
    const key = this.newKey();
    const target = this.pathFor(key);
    const temp = `${target}.part`;
    try {
      await pipeline(source, sizeLimiter(maxBytes), fs.createWriteStream(temp, { mode: 0o600 }));
      await fsp.rename(temp, target);
    } catch (error) {
      await fsp.rm(temp, { force: true });
      throw error;
    }
    const { size } = await fsp.stat(target);
    return { key, sizeBytes: size };
  }

  async putBuffer(data: Buffer, maxBytes: number): Promise<StoredFile> {
    if (data.length > maxBytes) {
      throw new AppError("FILE_TOO_LARGE", "The file is larger than the configured limit.");
    }
    const key = this.newKey();
    await fsp.writeFile(this.pathFor(key), data, { mode: 0o600 });
    return { key, sizeBytes: data.length };
  }

  async open(key: string) {
    const file = this.pathFor(key);
    try {
      const { size } = await fsp.stat(file);
      return { stream: fs.createReadStream(file) as Readable, sizeBytes: size };
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    if (!KEY.test(key)) return;
    await fsp.rm(this.pathFor(key), { force: true });
  }

  scratchPath(extension: string): string {
    const ext = extension.replace(/[^a-z0-9]/gi, "").slice(0, 8);
    return path.join(/*turbopackIgnore: true*/ this.scratch, `${this.newKey()}.${ext}`);
  }

  async adopt(scratch: string, maxBytes: number): Promise<StoredFile> {
    const resolved = path.resolve(scratch);
    if (path.dirname(resolved) !== this.scratch) throw new AppError("FORBIDDEN", "Invalid scratch path.");
    const { size } = await fsp.stat(resolved);
    if (size > maxBytes) {
      await fsp.rm(resolved, { force: true });
      throw new AppError("FILE_TOO_LARGE", "The file is larger than the configured limit.");
    }
    const key = this.newKey();
    await fsp.rename(resolved, this.pathFor(key));
    return { key, sizeBytes: size };
  }

  async sweepOrphans(liveKeys: Set<string>, olderThanMs: number): Promise<number> {
    const cutoff = Date.now() - olderThanMs;
    let removed = 0;
    for (const dir of [this.root, this.scratch]) {
      let entries: string[] = [];
      try {
        entries = await fsp.readdir(dir);
      } catch {
        continue;
      }
      for (const name of entries) {
        const full = path.join(dir, name);
        const key = name.replace(/\.part$/, "");
        if (dir === this.root && KEY.test(name) && liveKeys.has(name)) continue;
        if (dir === this.root && !KEY.test(key)) continue; // e.g. ".scratch"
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
    }
    return removed;
  }
}

let storage: FileStorage | null = null;

/** Vercel Blob when BLOB_READ_WRITE_TOKEN is set, else this host's disk. */
export function getStorage(): FileStorage {
  if (storage) return storage;
  const config = getConfig();
  if (config.blobToken || config.blobStoreId) {
    storage = new BlobFileStorage(path.join(/*turbopackIgnore: true*/ config.storageDir, ".scratch"), config.blobToken);
  } else if (isServerless()) {
    throw new Error(
      "No Blob store is connected. On Vercel, connect a Blob store to the project (Storage → Blob) and redeploy.",
    );
  } else {
    storage = new LocalFileStorage(config.storageDir);
  }
  return storage;
}

export function setStorageForTests(s: FileStorage | null): void {
  storage = s;
}
