import crypto from "node:crypto";
import { getSecret } from "@/lib/config";

function mac(payload: string, secret: Buffer): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

export function sign(payload: string, secret: Buffer = getSecret()): string {
  return `${payload}.${mac(payload, secret)}`;
}

/** Returns the payload when the signature is valid, otherwise null. */
export function unsign(value: string, secret: Buffer = getSecret()): string | null {
  const idx = value.lastIndexOf(".");
  if (idx <= 0) return null;
  const payload = value.slice(0, idx);
  const given = Buffer.from(value.slice(idx + 1));
  const expected = Buffer.from(mac(payload, secret));
  if (given.length !== expected.length) return null;
  return crypto.timingSafeEqual(given, expected) ? payload : null;
}

/** Token for /api/files/[id]: binds job id + expiry, so links can't be forged or extended. */
export function fileToken(jobId: string, expiresAtMs: number, secret?: Buffer): string {
  const exp = Math.floor(expiresAtMs / 1000).toString(36);
  const sig = mac(`file:${jobId}:${exp}`, secret ?? getSecret());
  return `${exp}.${sig}`;
}

export function verifyFileToken(
  jobId: string,
  token: string,
  nowMs = Date.now(),
  secret?: Buffer,
): boolean {
  const [exp, sig] = token.split(".");
  if (!exp || !sig) return false;
  const expMs = Number.parseInt(exp, 36) * 1000;
  if (!Number.isFinite(expMs) || expMs < nowMs) return false;
  const expected = Buffer.from(mac(`file:${jobId}:${exp}`, secret ?? getSecret()));
  const given = Buffer.from(sig);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
