/**
 * Server configuration, read from environment variables. Server-only: never
 * import this from a client component (it reads secrets).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { isServerless } from "@/lib/runtime";

function int(name: string, fallback: number, min = 0): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value >= min ? value : fallback;
}

function str(name: string): string | null {
  const raw = process.env[name]?.trim();
  return raw ? raw : null;
}

function bool(name: string): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export interface ServerConfig {
  dataDir: string;
  storageDir: string;
  dbPath: string;
  fileTtlMinutes: number;
  analysisTtlMinutes: number;
  historyRetentionDays: number;
  maxFileSizeBytes: number;
  requestTimeoutMs: number;
  downloadTimeoutMs: number;
  rateLimitAnalyzePerMinute: number;
  rateLimitDownloadsPerMinute: number;
  trustProxy: boolean;
  youtubeApiKey: string | null;
  youtubeOAuthAccessToken: string | null;
  facebookAccessToken: string | null;
  facebookGraphVersion: string;
  mediaProcessorUrl: string | null;
  mediaProcessorToken: string | null;
  ffmpegPath: string | null;
  /** yt-dlp extraction backend for YouTube (see lib/media/ytdlp.ts). */
  ytDlpEnabled: boolean;
  ytDlpPath: string | null;
  workerPollMs: number;
  workerConcurrency: number;
  jobStaleMinutes: number;
  /** Postgres connection string. Set: jobs live in Postgres instead of the local SQLite file. */
  databaseUrl: string | null;
  /**
   * Vercel Blob: a read-write token, or a store id (authenticated with Vercel's
   * OIDC token). Either one set: files live in Blob instead of the local disk.
   */
  blobToken: string | null;
  blobStoreId: string | null;
}

let cached: ServerConfig | null = null;

export function getConfig(): ServerConfig {
  if (cached) return cached;
  // Serverless functions can only write to /tmp, and only until the instance stops.
  const serverless = isServerless();
  const dataDir = path.resolve(
    /*turbopackIgnore: true*/ process.env.DATA_DIR?.trim() || (serverless ? "/tmp/downit" : ".data"),
  );
  cached = {
    dataDir,
    storageDir: path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR?.trim() || path.join(dataDir, "files")),
    dbPath: path.join(/*turbopackIgnore: true*/ dataDir, "downit.db"),
    fileTtlMinutes: int("FILE_TTL_MINUTES", 60, 1),
    analysisTtlMinutes: int("ANALYSIS_TTL_MINUTES", 120, 5),
    historyRetentionDays: int("HISTORY_RETENTION_DAYS", 7, 1),
    // /tmp on Vercel holds 500 MB, and merging needs the video, the audio and the result at once.
    maxFileSizeBytes: int("MAX_FILE_SIZE_MB", serverless ? 150 : 500, 1) * 1024 * 1024,
    requestTimeoutMs: int("REQUEST_TIMEOUT_MS", 10_000, 1000),
    // A serverless job must finish (and upload) within the function's 300 s limit.
    downloadTimeoutMs: int("DOWNLOAD_TIMEOUT_MS", serverless ? 200_000 : 10 * 60_000, 5000),
    rateLimitAnalyzePerMinute: int("RATE_LIMIT_ANALYZE_PER_MIN", 20, 1),
    rateLimitDownloadsPerMinute: int("RATE_LIMIT_DOWNLOADS_PER_MIN", 10, 1),
    // Vercel's edge sets X-Forwarded-For itself, so it can be trusted there.
    trustProxy: process.env.TRUST_PROXY?.trim() ? bool("TRUST_PROXY") : serverless,
    youtubeApiKey: str("YOUTUBE_API_KEY"),
    youtubeOAuthAccessToken: str("YOUTUBE_OAUTH_ACCESS_TOKEN"),
    facebookAccessToken: str("FACEBOOK_ACCESS_TOKEN"),
    facebookGraphVersion: str("FACEBOOK_GRAPH_VERSION") ?? "v23.0",
    mediaProcessorUrl: str("MEDIA_PROCESSOR_URL"),
    mediaProcessorToken: str("MEDIA_PROCESSOR_TOKEN"),
    ffmpegPath: str("FFMPEG_PATH"),
    ytDlpEnabled: process.env.YTDLP_ENABLED?.trim() !== "0",
    ytDlpPath: str("YTDLP_PATH"),
    workerPollMs: int("WORKER_POLL_MS", 1500, 200),
    workerConcurrency: int("WORKER_CONCURRENCY", 2, 1),
    jobStaleMinutes: int("JOB_STALE_MINUTES", serverless ? 6 : 30, 1),
    databaseUrl: str("DATABASE_URL") ?? str("POSTGRES_URL"),
    blobToken: str("BLOB_READ_WRITE_TOKEN"),
    blobStoreId: str("BLOB_STORE_ID"),
  };
  return cached;
}

/** Test hook: forget cached config after changing process.env. */
export function resetConfigForTests(): void {
  cached = null;
  secret = null;
}

let secret: Buffer | null = null;

/**
 * HMAC secret for session cookies and file links. Production requires
 * SESSION_SECRET; development persists a random secret in the data directory
 * so cookies survive restarts.
 */
export function getSecret(): Buffer {
  if (secret) return secret;
  const fromEnv = str("SESSION_SECRET");
  if (fromEnv) {
    if (fromEnv.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters.");
    secret = Buffer.from(fromEnv, "utf8");
    return secret;
  }
  if (process.env.NODE_ENV === "production" && !bool("ALLOW_GENERATED_SECRET")) {
    throw new Error("SESSION_SECRET is required in production.");
  }
  const { dataDir } = getConfig();
  const file = path.join(dataDir, ".session-secret");
  fs.mkdirSync(dataDir, { recursive: true });
  try {
    secret = Buffer.from(fs.readFileSync(file, "utf8").trim(), "hex");
    if (secret.length < 32) throw new Error("short");
  } catch {
    secret = crypto.randomBytes(32);
    fs.writeFileSync(file, secret.toString("hex"), { mode: 0o600 });
  }
  return secret;
}
