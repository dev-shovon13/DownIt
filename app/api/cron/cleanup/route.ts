import crypto from "node:crypto";
import { json } from "@/lib/api/respond";
import { runCleanup } from "@/lib/jobs/runner";

export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/**
 * Daily cleanup on Vercel (vercel.json `crons`): expires files, applies the
 * history retention and deletes orphaned Blob files. Vercel calls it with
 * `Authorization: Bearer $CRON_SECRET`. Busy sites also clean up after
 * requests (lib/jobs/dispatch.ts); this covers quiet days.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return json({ error: { code: "FORBIDDEN", message: "Not allowed." } }, 401);
  await runCleanup();
  return json({ ok: true });
}
