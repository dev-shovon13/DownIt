/**
 * Persistence for analyses and download jobs. Every owner-facing query is
 * scoped by owner_id, so one browser can never read or modify another's jobs.
 * Runs on SQLite or Postgres (see lib/db.ts), so the SQL sticks to what both share.
 */
import crypto from "node:crypto";
import type { CaptionFormat, DownloadJob, DownloadKind, JobStatus, MediaInfo, Platform } from "@/types/media";
import { getSql, type Sql } from "@/lib/db";
import { fileToken } from "@/lib/security/signing";
import { effectiveStatus } from "./status";

export interface JobRow {
  id: string;
  owner_id: string;
  ticket_no: number;
  analysis_id: string;
  platform: Platform;
  source_id: string;
  source_url: string;
  kind: DownloadKind;
  option_id: string;
  caption_format: CaptionFormat | null;
  format_label: string;
  title: string;
  thumbnail_url: string | null;
  media_json: string;
  status: JobStatus;
  error_code: string | null;
  error_message: string | null;
  file_key: string | null;
  file_name: string | null;
  mime: string | null;
  size_bytes: number | null;
  attempts: number;
  locked_by: string | null;
  locked_at: number | null;
  created_at: number;
  updated_at: number;
  expires_at: number | null;
}

const newId = () => crypto.randomBytes(12).toString("base64url");
const keysOf = (rows: Array<{ file_key: string | null }>) =>
  rows.map((r) => r.file_key).filter((k): k is string => Boolean(k));

export async function saveAnalysis(
  ownerId: string,
  media: MediaInfo,
  ttlMinutes: number,
  db: Sql = getSql(),
): Promise<string> {
  const id = newId();
  const now = Date.now();
  await db.run(
    `INSERT INTO analyses (id, owner_id, platform, source_id, media_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, ownerId, media.platform, media.sourceId, JSON.stringify(media), now, now + ttlMinutes * 60_000],
  );
  return id;
}

export async function getAnalysis(
  ownerId: string,
  id: string,
  db: Sql = getSql(),
): Promise<{ media: MediaInfo; expired: boolean } | null> {
  const row = await db.get<{ media_json: string; expires_at: number }>(
    `SELECT media_json, expires_at FROM analyses WHERE id = ? AND owner_id = ?`,
    [id, ownerId],
  );
  if (!row) return null;
  return { media: JSON.parse(row.media_json) as MediaInfo, expired: row.expires_at <= Date.now() };
}

export interface NewJob {
  ownerId: string;
  analysisId: string;
  media: MediaInfo;
  kind: DownloadKind;
  optionId: string;
  captionFormat: CaptionFormat | null;
  formatLabel: string;
}

/** Returns an equivalent job that is still in flight or downloadable, if any. */
export async function findReusableJob(job: NewJob, db: Sql = getSql()): Promise<JobRow | null> {
  return db.get<JobRow>(
    `SELECT * FROM jobs
     WHERE owner_id = ? AND platform = ? AND source_id = ? AND kind = ? AND option_id = ?
       AND COALESCE(caption_format, '') = ?
       AND (status IN ('queued', 'processing') OR (status = 'ready' AND expires_at > ?))
     ORDER BY created_at DESC LIMIT 1`,
    [job.ownerId, job.media.platform, job.media.sourceId, job.kind, job.optionId, job.captionFormat ?? "", Date.now()],
  );
}

export async function createJob(job: NewJob, db: Sql = getSql()): Promise<JobRow> {
  const id = newId();
  const now = Date.now();
  // One statement, so the next ticket number is read and used atomically.
  const row = await db.get<JobRow>(
    `INSERT INTO jobs (id, owner_id, ticket_no, analysis_id, platform, source_id, source_url, kind, option_id,
       caption_format, format_label, title, thumbnail_url, media_json, status, created_at, updated_at)
     VALUES (?, ?, (SELECT COALESCE(MAX(ticket_no), 0) + 1 FROM jobs WHERE owner_id = ?), ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?, ?, 'queued', ?, ?)
     RETURNING *`,
    [
      id,
      job.ownerId,
      job.ownerId,
      job.analysisId,
      job.media.platform,
      job.media.sourceId,
      job.media.canonicalUrl,
      job.kind,
      job.optionId,
      job.captionFormat,
      job.formatLabel,
      job.media.title,
      job.media.thumbnailUrl,
      JSON.stringify(job.media),
      now,
      now,
    ],
  );
  return row!;
}

export async function getJob(ownerId: string, id: string, db: Sql = getSql()): Promise<JobRow | null> {
  return db.get<JobRow>(`SELECT * FROM jobs WHERE id = ? AND owner_id = ?`, [id, ownerId]);
}

export async function getJobById(id: string, db: Sql = getSql()): Promise<JobRow | null> {
  return db.get<JobRow>(`SELECT * FROM jobs WHERE id = ?`, [id]);
}

export async function listJobs(ownerId: string, limit = 100, db: Sql = getSql()): Promise<JobRow[]> {
  return db.all<JobRow>(`SELECT * FROM jobs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?`, [ownerId, limit]);
}

/** Atomically moves the oldest queued job to processing and returns it. */
export async function claimNextJob(workerId: string, db: Sql = getSql()): Promise<JobRow | null> {
  const now = Date.now();
  return db.get<JobRow>(
    `UPDATE jobs SET status = 'processing', locked_by = ?, locked_at = ?, attempts = attempts + 1, updated_at = ?
     WHERE id = (SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1) AND status = 'queued'
     RETURNING *`,
    [workerId, now, now],
  );
}

/** Atomically moves one specific queued job to processing; null if someone else has it. */
export async function claimJob(id: string, workerId: string, db: Sql = getSql()): Promise<JobRow | null> {
  const now = Date.now();
  return db.get<JobRow>(
    `UPDATE jobs SET status = 'processing', locked_by = ?, locked_at = ?, attempts = attempts + 1, updated_at = ?
     WHERE id = ? AND status = 'queued'
     RETURNING *`,
    [workerId, now, now, id],
  );
}

export async function markReady(
  id: string,
  file: { key: string; name: string; mime: string; sizeBytes: number; expiresAt: number },
  db: Sql = getSql(),
): Promise<boolean> {
  const changed = await db.run(
    `UPDATE jobs SET status = 'ready', file_key = ?, file_name = ?, mime = ?, size_bytes = ?, expires_at = ?,
       error_code = NULL, error_message = NULL, locked_by = NULL, locked_at = NULL, updated_at = ?
     WHERE id = ? AND status = 'processing'`,
    [file.key, file.name, file.mime, file.sizeBytes, file.expiresAt, Date.now(), id],
  );
  return changed > 0;
}

export async function markFailed(id: string, code: string, message: string, db: Sql = getSql()): Promise<void> {
  await db.run(
    `UPDATE jobs SET status = 'failed', error_code = ?, error_message = ?, locked_by = NULL, locked_at = NULL,
       updated_at = ? WHERE id = ? AND status IN ('queued', 'processing')`,
    [code, message, Date.now(), id],
  );
}

export async function requeueJob(ownerId: string, id: string, db: Sql = getSql()): Promise<JobRow | null> {
  await db.run(
    `UPDATE jobs SET status = 'queued', error_code = NULL, error_message = NULL, updated_at = ?
     WHERE id = ? AND owner_id = ? AND status = 'failed'`,
    [Date.now(), id, ownerId],
  );
  return getJob(ownerId, id, db);
}

/** Removes a job from history; returns its stored file key for deletion. */
export async function deleteJob(
  ownerId: string,
  id: string,
  db: Sql = getSql(),
): Promise<{ fileKey: string | null } | null> {
  const row = await db.get<{ file_key: string | null }>(
    `DELETE FROM jobs WHERE id = ? AND owner_id = ? RETURNING file_key`,
    [id, ownerId],
  );
  return row ? { fileKey: row.file_key } : null;
}

export async function clearJobs(ownerId: string, db: Sql = getSql()): Promise<string[]> {
  return keysOf(await db.all(`DELETE FROM jobs WHERE owner_id = ? RETURNING file_key`, [ownerId]));
}

/** Marks ready jobs past their expiry as expired; returns file keys to delete. */
export async function expireDueJobs(now = Date.now(), db: Sql = getSql()): Promise<string[]> {
  // RETURNING yields post-update values, so read the keys before clearing them.
  const due = await db.all<{ id: string; file_key: string | null }>(
    `SELECT id, file_key FROM jobs WHERE status = 'ready' AND expires_at <= ?`,
    [now],
  );
  const keys: string[] = [];
  for (const row of due) {
    const changed = await db.run(
      `UPDATE jobs SET status = 'expired', file_key = NULL, updated_at = ? WHERE id = ? AND status = 'ready'`,
      [now, row.id],
    );
    // Only the process that expired the job deletes its file.
    if (changed > 0 && row.file_key) keys.push(row.file_key);
  }
  return keys;
}

/** Requeues (or fails, after 3 attempts) jobs whose worker vanished mid-job. */
export async function recoverStaleJobs(staleMs: number, now = Date.now(), db: Sql = getSql()): Promise<number> {
  const cutoff = now - staleMs;
  const failed = await db.run(
    `UPDATE jobs SET status = 'failed', error_code = 'PROCESSING_FAILED',
       error_message = 'Preparing the file took too long and was stopped.', locked_by = NULL, locked_at = NULL, updated_at = ?
     WHERE status = 'processing' AND locked_at < ? AND attempts >= 3`,
    [now, cutoff],
  );
  const requeued = await db.run(
    `UPDATE jobs SET status = 'queued', locked_by = NULL, locked_at = NULL, updated_at = ?
     WHERE status = 'processing' AND locked_at < ?`,
    [now, cutoff],
  );
  return failed + requeued;
}

/** Queued jobs nobody has picked up for `olderThanMs` (serverless: their trigger was lost). */
export async function listIdleQueuedJobs(olderThanMs: number, now = Date.now(), db: Sql = getSql()): Promise<string[]> {
  const rows = await db.all<{ id: string }>(
    `SELECT id FROM jobs WHERE status = 'queued' AND updated_at < ? ORDER BY created_at LIMIT 10`,
    [now - olderThanMs],
  );
  return rows.map((r) => r.id);
}

/** Deletes history and analyses past retention. Returns file keys to delete. */
export async function purgeOld(retentionDays: number, now = Date.now(), db: Sql = getSql()): Promise<string[]> {
  const cutoff = now - retentionDays * 24 * 60 * 60_000;
  await db.run(`DELETE FROM analyses WHERE expires_at <= ?`, [now]);
  return keysOf(
    await db.all(
      `DELETE FROM jobs WHERE created_at < ? AND status NOT IN ('queued', 'processing') RETURNING file_key`,
      [cutoff],
    ),
  );
}

export async function liveFileKeys(db: Sql = getSql()): Promise<Set<string>> {
  const rows = await db.all<{ file_key: string }>(`SELECT file_key FROM jobs WHERE file_key IS NOT NULL`);
  return new Set(rows.map((r) => r.file_key));
}

/** Converts a row to the public API shape. Never exposes storage keys. */
export function toPublicJob(row: JobRow, now = Date.now()): DownloadJob {
  const status = effectiveStatus(row.status, row.expires_at, now);
  const ready = status === "ready" && row.expires_at != null;
  return {
    id: row.id,
    ticketNumber: row.ticket_no,
    platform: row.platform,
    kind: row.kind,
    optionId: row.option_id,
    captionFormat: row.caption_format,
    formatLabel: row.format_label,
    title: row.title,
    thumbnailUrl: row.thumbnail_url,
    sourceUrl: row.source_url,
    status,
    error: status === "failed" && row.error_code ? { code: row.error_code, message: row.error_message ?? "" } : null,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    downloadUrl: ready ? `/api/files/${row.id}?t=${fileToken(row.id, row.expires_at!)}` : null,
  };
}
