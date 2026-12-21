/**
 * The job store, behind one small async SQL interface with two drivers:
 *
 *  - SQLite (Node's built-in node:sqlite) for self-hosting. The web server and
 *    the worker process share one file; WAL mode allows concurrent readers.
 *  - Postgres when DATABASE_URL is set, e.g. Neon on Vercel, where there is
 *    no persistent disk and every function instance needs the same data.
 *
 * Queries are written once, with `?` placeholders, in SQL both understand.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getConfig } from "@/lib/config";
import { isServerless } from "@/lib/runtime";

export type SqlParam = string | number | null;

export interface Sql {
  readonly dialect: "sqlite" | "postgres";
  all<T>(text: string, params?: SqlParam[]): Promise<T[]>;
  get<T>(text: string, params?: SqlParam[]): Promise<T | null>;
  /** Runs a statement and returns the number of rows it changed. */
  run(text: string, params?: SqlParam[]): Promise<number>;
}

const SQLITE_SCHEMA = `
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

/** Same tables; timestamps (ms) and byte sizes need BIGINT in Postgres. */
const PG_SCHEMA = SQLITE_SCHEMA.replace(
  /^(\s+(?:created_at|expires_at|updated_at|locked_at|size_bytes)\s+)INTEGER/gm,
  "$1BIGINT",
);

// ─── SQLite driver ──────────────────────────────────────────────────────────

const globalForDb = globalThis as unknown as { __downitDb?: DatabaseSync; __downitDbPath?: string };

export function openDatabase(file: string): DatabaseSync {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SQLITE_SCHEMA);
  return db;
}

/** The shared SQLite connection (self-hosted mode). */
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

/** Wraps the shared SQLite connection, looked up on every call so tests can swap it. */
export function sqliteSql(db: () => DatabaseSync = getDb): Sql {
  return {
    dialect: "sqlite",
    async all<T>(text: string, params: SqlParam[] = []) {
      return db().prepare(text).all(...params) as T[];
    },
    async get<T>(text: string, params: SqlParam[] = []) {
      return (db().prepare(text).get(...params) as T | undefined) ?? null;
    },
    async run(text: string, params: SqlParam[] = []) {
      return Number(db().prepare(text).run(...params).changes);
    },
  };
}

// ─── Postgres driver ────────────────────────────────────────────────────────

/** What the Postgres driver needs. node-postgres' Pool and PGlite (tests) both fit. */
export interface PgClient {
  query(text: string, params?: SqlParam[]): Promise<{ rows: unknown[]; rowCount?: number | null; affectedRows?: number }>;
  /** Runs several statements at once (the schema). */
  exec(text: string): Promise<unknown>;
}

/** `?` placeholders become `$1, $2, …`. DownIt's SQL never contains a literal `?`. */
export function toPgPlaceholders(text: string): string {
  let n = 0;
  return text.replace(/\?/g, () => `$${++n}`);
}

function normalizeRow(row: unknown): unknown {
  if (!row || typeof row !== "object") return row;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) out[key] = typeof value === "bigint" ? Number(value) : value;
  return out;
}

export function pgSql(client: PgClient): Sql {
  let ready: Promise<void> | null = null;
  const ensureSchema = () => {
    ready ??= (async () => {
      try {
        await client.exec(PG_SCHEMA);
      } catch {
        // Two cold instances creating the tables at once can collide; the retry sees them.
        await client.exec(PG_SCHEMA);
      }
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
    return ready;
  };
  const query = async (text: string, params: SqlParam[]) => {
    await ensureSchema();
    return client.query(toPgPlaceholders(text), params);
  };
  return {
    dialect: "postgres",
    async all<T>(text: string, params: SqlParam[] = []) {
      return (await query(text, params)).rows.map(normalizeRow) as T[];
    },
    async get<T>(text: string, params: SqlParam[] = []) {
      const { rows } = await query(text, params);
      return rows.length ? (normalizeRow(rows[0]) as T) : null;
    },
    async run(text: string, params: SqlParam[] = []) {
      const result = await query(text, params);
      return Number(result.rowCount ?? result.affectedRows ?? 0);
    },
  };
}

async function poolFromUrl(connectionString: string): Promise<PgClient> {
  const { Pool, types } = await import("pg");
  const parseInt8 = (value: string) => Number(value);
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 5_000,
    // BIGINT columns hold millisecond timestamps and byte sizes: safe as JS numbers.
    types: {
      getTypeParser: ((oid: number, format?: "text" | "binary") =>
        oid === types.builtins.INT8 ? parseInt8 : types.getTypeParser(oid, format)) as typeof types.getTypeParser,
    },
  });
  if (isServerless()) {
    // Lets Vercel close idle connections before it suspends the function.
    const { attachDatabasePool } = await import("@vercel/functions");
    attachDatabasePool(pool);
  }
  return {
    query: (text, params) => pool.query(text, params),
    exec: (text) => pool.query(text),
  };
}

/** A Postgres client that connects on first use. */
function lazyPgClient(connectionString: string): PgClient {
  let client: Promise<PgClient> | null = null;
  const get = () => (client ??= poolFromUrl(connectionString));
  return {
    query: async (text, params) => (await get()).query(text, params),
    exec: async (text) => (await get()).exec(text),
  };
}

// ─── Selection ──────────────────────────────────────────────────────────────

const globalForSql = globalThis as unknown as {
  __downitSql?: Sql;
  __downitSqlUrl?: string;
  __downitSqlOverride?: Sql | null;
};

/** Postgres when DATABASE_URL is set, else the local SQLite file. */
export function getSql(): Sql {
  if (globalForSql.__downitSqlOverride) return globalForSql.__downitSqlOverride;
  const url = getConfig().databaseUrl;
  if (url) {
    if (!globalForSql.__downitSql || globalForSql.__downitSqlUrl !== url) {
      globalForSql.__downitSql = pgSql(lazyPgClient(url));
      globalForSql.__downitSqlUrl = url;
    }
    return globalForSql.__downitSql;
  }
  if (isServerless()) {
    throw new Error(
      "DATABASE_URL is not set. On Vercel, connect a Postgres database to the project (Storage → Neon) and redeploy.",
    );
  }
  return sqliteSql();
}

/** Test hook: sends every query to `sql`; null restores the default. */
export function setSqlForTests(sql: Sql | null): void {
  globalForSql.__downitSqlOverride = sql;
}
