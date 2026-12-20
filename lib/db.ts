/**
 * SQLite (Node's built-in node:sqlite) shared by the web server and the
 * worker process. WAL mode allows concurrent readers with one writer, which
 * is what a single-host deployment needs. For multi-host deployments, swap
 * the repositories in lib/jobs for a Postgres/Redis-backed implementation.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getConfig } from "@/lib/config";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS analyses (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,
  platform    TEXT NOT NULL,
  source_id   TEXT NOT NULL,
  media_json  TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS analyses_owner ON analyses(owner_id);
CREATE INDEX IF NOT EXISTS analyses_expires ON analyses(expires_at);

CREATE TABLE IF NOT EXISTS jobs (
  id              TEXT PRIMARY KEY,
  owner_id        TEXT NOT NULL,
  ticket_no       INTEGER NOT NULL,
  analysis_id     TEXT NOT NULL,
  platform        TEXT NOT NULL,
  source_id       TEXT NOT NULL,
  source_url      TEXT NOT NULL,
  kind            TEXT NOT NULL,
  option_id       TEXT NOT NULL,
  caption_format  TEXT,
  format_label    TEXT NOT NULL,
  title           TEXT NOT NULL,
  thumbnail_url   TEXT,
  media_json      TEXT NOT NULL,
  status          TEXT NOT NULL,
  error_code      TEXT,
  error_message   TEXT,
  file_key        TEXT,
  file_name       TEXT,
  mime            TEXT,
  size_bytes      INTEGER,
  attempts        INTEGER NOT NULL DEFAULT 0,
  locked_by       TEXT,
  locked_at       INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  expires_at      INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_owner ON jobs(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, created_at);
CREATE INDEX IF NOT EXISTS jobs_expires ON jobs(expires_at);
`;

const globalForDb = globalThis as unknown as { __downitDb?: DatabaseSync; __downitDbPath?: string };

export function openDatabase(file: string): DatabaseSync {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

export function getDb(): DatabaseSync {
  const file = getConfig().dbPath;
  if (!globalForDb.__downitDb || globalForDb.__downitDbPath !== file) {
    globalForDb.__downitDb?.close();
    globalForDb.__downitDb = openDatabase(file);
    globalForDb.__downitDbPath = file;
  }
  return globalForDb.__downitDb;
}

/** Closes the shared connection (graceful shutdown, tests). */
export function closeDb(): void {
  globalForDb.__downitDb?.close();
  globalForDb.__downitDb = undefined;
  globalForDb.__downitDbPath = undefined;
}

/** Test hook. */
export function setDbForTests(db: DatabaseSync | null): void {
  globalForDb.__downitDb = db ?? undefined;
  globalForDb.__downitDbPath = db ? getConfig().dbPath : undefined;
}

/** Runs fn inside BEGIN IMMEDIATE … COMMIT. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
