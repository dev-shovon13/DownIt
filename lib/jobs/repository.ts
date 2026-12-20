/**
 * Persistence for analyses and download jobs. Every owner-facing query is
 * scoped by owner_id, so one browser can never read or modify another's jobs.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CaptionFormat, DownloadJob, DownloadKind, JobStatus, MediaInfo, Platform } from "@/types/media";
import { getDb, transaction } from "@/lib/db";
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

export function saveAnalysis(ownerId: string, media: MediaInfo, ttlMinutes: number, db: DatabaseSync = getDb()): string {
  const id = newId();
  const now = Date.now();
  db.prepare(
    `INSERT INTO analyses (id, owner_id, platform, source_id, media_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, ownerId, media.platform, media.sourceId, JSON.stringify(media), now, now + ttlMinutes * 60_000);
  return id;
}

export function getAnalysis(
  ownerId: string,
  id: string,
  db: DatabaseSync = getDb(),
): { media: MediaInfo; expired: boolean } | null {
  const row = db
    .prepare(`SELECT media_json, expires_at FROM analyses WHERE id = ? AND owner_id = ?`)
    .get(id, ownerId) as { media_json: string; expires_at: number } | undefined;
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
export function findReusableJob(job: NewJob, db: DatabaseSync = getDb()): JobRow | null {
  const row = db
    .prepare(
      `SELECT * FROM jobs
       WHERE owner_id = ? AND platform = ? AND source_id = ? AND kind = ? AND option_id = ?
         AND IFNULL(caption_format, '') = ?
         AND (status IN ('queued', 'processing') OR (status = 'ready' AND expires_at > ?))
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(
      job.ownerId,
      job.media.platform,
      job.media.sourceId,
      job.kind,
      job.optionId,
      job.captionFormat ?? "",
      Date.now(),
    ) as JobRow | undefined;
  return row ?? null;
}

export function createJob(job: NewJob, db: DatabaseSync = getDb()): JobRow {
  return transaction(db, () => {
    const { next } = db
      .prepare(`SELECT IFNULL(MAX(ticket_no), 0) + 1 AS next FROM jobs WHERE owner_id = ?`)
      .get(job.ownerId) as { next: number };
    const id = newId();
    const now = Date.now();
    db.prepare(
      `INSERT INTO jobs (id, owner_id, ticket_no, analysis_id, platform, source_id, source_url, kind, option_id,
        caption_format, format_label, title, thumbnail_url, media_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
    ).run(
      id,
      job.ownerId,
      next,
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
    );
    return db.prepare(`SELECT * FROM jobs WHERE id = ?`).get(id) as unknown as JobRow;
  });
}

export function getJob(ownerId: string, id: string, db: DatabaseSync = getDb()): JobRow | null {
  return (db.prepare(`SELECT * FROM jobs WHERE id = ? AND owner_id = ?`).get(id, ownerId) as JobRow | undefined) ?? null;
}

export function getJobById(id: string, db: DatabaseSync = getDb()): JobRow | null {
  return (db.prepare(`SELECT * FROM jobs WHERE id = ?`).get(id) as JobRow | undefined) ?? null;
}

export function listJobs(ownerId: string, limit = 100, db: DatabaseSync = getDb()): JobRow[] {
  return db
    .prepare(`SELECT * FROM jobs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?`)
    .all(ownerId, limit) as unknown as JobRow[];
}

/** Atomically moves the oldest queued job to processing and returns it. */
export function claimNextJob(workerId: string, db: DatabaseSync = getDb()): JobRow | null {
  const now = Date.now();
  const row = db
    .prepare(
      `UPDATE jobs SET status = 'processing', locked_by = ?, locked_at = ?, attempts = attempts + 1, updated_at = ?
       WHERE id = (SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1) AND status = 'queued'
       RETURNING *`,
    )
    .get(workerId, now, now) as JobRow | undefined;
  return row ?? null;
}

export function markReady(
  id: string,
  file: { key: string; name: string; mime: string; sizeBytes: number; expiresAt: number },
  db: DatabaseSync = getDb(),
): boolean {
  const result = db
    .prepare(
      `UPDATE jobs SET status = 'ready', file_key = ?, file_name = ?, mime = ?, size_bytes = ?, expires_at = ?,
         error_code = NULL, error_message = NULL, locked_by = NULL, locked_at = NULL, updated_at = ?
       WHERE id = ? AND status = 'processing'`,
    )
    .run(file.key, file.name, file.mime, file.sizeBytes, file.expiresAt, Date.now(), id);
  return Number(result.changes) > 0;
}

export function markFailed(id: string, code: string, message: string, db: DatabaseSync = getDb()): void {
  db.prepare(
    `UPDATE jobs SET status = 'failed', error_code = ?, error_message = ?, locked_by = NULL, locked_at = NULL,
       updated_at = ? WHERE id = ? AND status IN ('queued', 'processing')`,
  ).run(code, message, Date.now(), id);
}

export function requeueJob(ownerId: string, id: string, db: DatabaseSync = getDb()): JobRow | null {
  db.prepare(
    `UPDATE jobs SET status = 'queued', error_code = NULL, error_message = NULL, updated_at = ?
     WHERE id = ? AND owner_id = ? AND status = 'failed'`,
  ).run(Date.now(), id, ownerId);
  return getJob(ownerId, id, db);
}

/** Removes a job from history; returns its stored file key for deletion. */
export function deleteJob(ownerId: string, id: string, db: DatabaseSync = getDb()): { fileKey: string | null } | null {
  const row = db
    .prepare(`DELETE FROM jobs WHERE id = ? AND owner_id = ? RETURNING file_key`)
    .get(id, ownerId) as { file_key: string | null } | undefined;
  return row ? { fileKey: row.file_key } : null;
}

export function clearJobs(ownerId: string, db: DatabaseSync = getDb()): string[] {
  const rows = db
    .prepare(`DELETE FROM jobs WHERE owner_id = ? RETURNING file_key`)
    .all(ownerId) as Array<{ file_key: string | null }>;
  return rows.map((r) => r.file_key).filter((k): k is string => Boolean(k));
}

/** Marks ready jobs past their expiry as expired; returns file keys to delete. */
export function expireDueJobs(now = Date.now(), db: DatabaseSync = getDb()): string[] {
  // RETURNING yields post-update values, so read the keys before clearing them.
  return transaction(db, () => {
    const rows = db
      .prepare(`SELECT id, file_key FROM jobs WHERE status = 'ready' AND expires_at <= ?`)
      .all(now) as Array<{ id: string; file_key: string | null }>;
    const update = db.prepare(
      `UPDATE jobs SET status = 'expired', file_key = NULL, updated_at = ? WHERE id = ? AND status = 'ready'`,
    );
    for (const row of rows) update.run(now, row.id);
    return rows.map((r) => r.file_key).filter((k): k is string => Boolean(k));
  });
}

/** Requeues (or fails, after 3 attempts) jobs whose worker vanished mid-job. */
export function recoverStaleJobs(staleMs: number, now = Date.now(), db: DatabaseSync = getDb()): number {
  const cutoff = now - staleMs;
  const failed = db
    .prepare(
      `UPDATE jobs SET status = 'failed', error_code = 'PROCESSING_FAILED',
         error_message = 'Preparing the file took too long and was stopped.', locked_by = NULL, locked_at = NULL, updated_at = ?
       WHERE status = 'processing' AND locked_at < ? AND attempts >= 3`,
    )
    .run(now, cutoff);
  const requeued = db
    .prepare(
      `UPDATE jobs SET status = 'queued', locked_by = NULL, locked_at = NULL, updated_at = ?
       WHERE status = 'processing' AND locked_at < ?`,
    )
    .run(now, cutoff);
  return Number(failed.changes) + Number(requeued.changes);
}

/** Deletes history and analyses past retention. Returns file keys to delete. */
export function purgeOld(retentionDays: number, now = Date.now(), db: DatabaseSync = getDb()): string[] {
  const cutoff = now - retentionDays * 24 * 60 * 60_000;
  db.prepare(`DELETE FROM analyses WHERE expires_at <= ?`).run(now);
  const rows = db
    .prepare(
      `DELETE FROM jobs WHERE created_at < ? AND status NOT IN ('queued', 'processing') RETURNING file_key`,
    )
    .all(cutoff) as Array<{ file_key: string | null }>;
  return rows.map((r) => r.file_key).filter((k): k is string => Boolean(k));
}

export function liveFileKeys(db: DatabaseSync = getDb()): Set<string> {
  const rows = db.prepare(`SELECT file_key FROM jobs WHERE file_key IS NOT NULL`).all() as Array<{ file_key: string }>;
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
