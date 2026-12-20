/**
 * Per-request helpers for route handlers: anonymous browser ownership,
 * client identification for rate limiting, and same-origin enforcement.
 */
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getConfig } from "@/lib/config";
import { AppError } from "@/lib/errors/app-error";
import { sign, unsign } from "./signing";
import { limiter } from "./rate-limit";

export const OWNER_COOKIE = "downit_sid";
const OWNER_ID = /^[A-Za-z0-9_-]{22}$/;

/** Reads the signed owner cookie without creating one. */
export async function readOwner(): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(OWNER_COOKIE)?.value;
  if (!raw) return null;
  const id = unsign(raw);
  return id && OWNER_ID.test(id) ? id : null;
}

/**
 * Returns this browser's anonymous owner id, issuing a signed httpOnly cookie
 * on first use. Jobs and analyses are always scoped to this id.
 */
export async function ensureOwner(): Promise<string> {
  const existing = await readOwner();
  if (existing) return existing;
  const id = crypto.randomBytes(16).toString("base64url");
  const store = await cookies();
  store.set(OWNER_COOKIE, sign(id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: getConfig().historyRetentionDays * 24 * 60 * 60,
  });
  return id;
}

export function clientKey(request: Request, ownerId: string | null): string {
  if (getConfig().trustProxy) {
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const real = request.headers.get("x-real-ip")?.trim();
    const ip = forwarded || real;
    if (ip) return `ip:${ip}`;
  }
  return ownerId ? `owner:${ownerId}` : "anonymous";
}

export function enforceRateLimit(name: string, limit: number, key: string): void {
  const result = limiter(name, limit).hit(key);
  if (!result.allowed) {
    throw new AppError("RATE_LIMITED", "Too many requests. Try again shortly.", {
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
}

/**
 * CSRF defence for state-changing requests: browsers always send Origin on
 * cross-origin POST/DELETE, so a mismatching Origin is rejected.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return; // same-origin navigations / non-browser clients
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AppError("FORBIDDEN", "Cross-origin request rejected.");
  }
  if (!host || originHost !== host) {
    throw new AppError("FORBIDDEN", "Cross-origin request rejected.");
  }
}
