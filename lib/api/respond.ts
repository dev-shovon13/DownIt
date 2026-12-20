/** Uniform JSON responses and error handling for route handlers. */
import { ZodError } from "zod";
import { AppError, toAppError } from "@/lib/errors/app-error";

const NO_STORE = { "cache-control": "no-store" };

export function json<T>(data: T, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { ...NO_STORE, ...headers } });
}

export function errorResponse(error: unknown): Response {
  const appError =
    error instanceof ZodError
      ? new AppError("BAD_REQUEST", "The request was malformed.")
      : toAppError(error);
  if (appError.code === "INTERNAL") console.error("[api]", error);
  const headers: Record<string, string> = {};
  if (appError.retryAfterSeconds) headers["retry-after"] = String(appError.retryAfterSeconds);
  return json({ error: { code: appError.code, message: appError.message } }, appError.status, headers);
}

/** Parses a JSON body with a size cap. */
export async function readJson(request: Request, maxBytes = 16 * 1024): Promise<unknown> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) {
    throw new AppError("BAD_REQUEST", "Request body too large.");
  }
  const text = await request.text();
  if (text.length > maxBytes) throw new AppError("BAD_REQUEST", "Request body too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError("BAD_REQUEST", "Request body must be JSON.");
  }
}
