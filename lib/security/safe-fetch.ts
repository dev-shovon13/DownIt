/**
 * SSRF-hardened outbound HTTP client. Every request:
 *  - must be https,
 *  - must target a host on the caller's explicit allowlist,
 *  - resolves DNS through a validating lookup that rejects private, loopback,
 *    link-local and reserved addresses (the validated address is the one the
 *    socket connects to, so there is no DNS-rebinding window),
 *  - re-validates every redirect hop,
 *  - has a hard deadline and an optional body-size cap.
 */
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import type { LookupFunction } from "node:net";
import { AppError } from "@/lib/errors/app-error";
import { isPublicAddress } from "./ip";

export type HostRule = string; // "api.example.com" (exact) or ".example.com" (suffix)

export function hostAllowed(host: string, rules: readonly HostRule[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return rules.some((rule) => {
    const r = rule.toLowerCase();
    if (r.startsWith(".")) return h.endsWith(r) || h === r.slice(1);
    return h === r;
  });
}

export class BlockedRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedRequestError";
  }
}

const validatingLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => !isPublicAddress(a.address))) {
      return callback(
        new BlockedRequestError(`Refusing to connect to a non-public address for ${hostname}`),
        "",
        4,
      );
    }
    if ((options as dns.LookupOptions).all) {
      return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    }
    callback(null, list[0].address, list[0].family);
  });
};

export interface SafeRequestOptions {
  allowedHosts: readonly HostRule[];
  method?: "GET" | "HEAD" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxRedirects?: number;
  followRedirects?: boolean;
}

export interface SafeResponse {
  status: number;
  headers: IncomingHttpHeaders;
  finalUrl: string;
  body: IncomingMessage;
}

export function assertSafeUrl(raw: string, allowedHosts: readonly HostRule[]): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedRequestError("Invalid URL");
  }
  if (url.protocol !== "https:") throw new BlockedRequestError("Only https is allowed");
  if (url.username || url.password) throw new BlockedRequestError("Credentials in URL");
  if (url.port && url.port !== "443") throw new BlockedRequestError("Non-standard port");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) throw new BlockedRequestError("IP literals are not allowed");
  if (!hostAllowed(host, allowedHosts)) {
    throw new BlockedRequestError(`Host not on allowlist: ${host}`);
  }
  return url;
}

function once(url: URL, opts: SafeRequestOptions, deadline: number): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new AppError("TIMEOUT", "The request timed out."));
    const req = https.request(
      url,
      {
        method: opts.method ?? "GET",
        headers: { "user-agent": "DownIt/1.0", ...opts.headers },
        lookup: validatingLookup,
        timeout: remaining,
      },
      resolve,
    );
    const timer = setTimeout(
      () => req.destroy(new AppError("TIMEOUT", "The request timed out.")),
      remaining,
    );
    req.on("response", (res) => {
      // Keep the deadline running until the body is consumed or abandoned.
      res.on("close", () => clearTimeout(timer));
    });
    req.on("timeout", () => req.destroy(new AppError("TIMEOUT", "The request timed out.")));
    req.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

export async function safeRequest(rawUrl: string, opts: SafeRequestOptions): Promise<SafeResponse> {
  const maxRedirects = opts.maxRedirects ?? 3;
  const follow = opts.followRedirects ?? true;
  const deadline = Date.now() + opts.timeoutMs;
  let url = assertSafeUrl(rawUrl, opts.allowedHosts);

  for (let hop = 0; ; hop++) {
    const res = await once(url, opts, deadline);
    const status = res.statusCode ?? 0;
    const location = res.headers.location;
    if (follow && status >= 300 && status < 400 && location) {
      res.resume();
      if (hop >= maxRedirects) throw new BlockedRequestError("Too many redirects");
      url = assertSafeUrl(new URL(location, url).toString(), opts.allowedHosts);
      continue;
    }
    return { status, headers: res.headers, finalUrl: url.toString(), body: res };
  }
}

/** Reads a response body into a string, aborting past `maxBytes`. */
export async function readBody(res: IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > maxBytes) {
      res.destroy();
      throw new AppError("FILE_TOO_LARGE", "The response was larger than allowed.");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function safeFetchText(
  url: string,
  opts: SafeRequestOptions & { maxBytes?: number },
): Promise<{ status: number; text: string; headers: IncomingHttpHeaders; finalUrl: string }> {
  const res = await safeRequest(url, opts);
  const text = await readBody(res.body, opts.maxBytes ?? 2 * 1024 * 1024);
  return { status: res.status, text, headers: res.headers, finalUrl: res.finalUrl };
}

export async function safeFetchJson<T = unknown>(
  url: string,
  opts: SafeRequestOptions & { maxBytes?: number },
): Promise<{ status: number; data: T | null; headers: IncomingHttpHeaders }> {
  const { status, text, headers } = await safeFetchText(url, opts);
  let data: T | null = null;
  try {
    data = text ? (JSON.parse(text) as T) : null;
  } catch {
    data = null;
  }
  return { status, data, headers };
}
