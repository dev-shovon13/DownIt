import type { ErrorCode } from "./codes";

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  INVALID_URL: 400,
  UNSUPPORTED_PLATFORM: 422,
  UNSUPPORTED_URL: 422,
  PRIVATE_CONTENT: 403,
  NOT_FOUND: 404,
  RESTRICTED: 451,
  PROVIDER_NOT_CONFIGURED: 503,
  PROVIDER_ERROR: 502,
  RATE_LIMITED: 429,
  TIMEOUT: 504,
  FORMAT_UNAVAILABLE: 422,
  CAPTIONS_UNAVAILABLE: 422,
  FILE_TOO_LARGE: 413,
  PROCESSING_FAILED: 500,
  EXPIRED: 410,
  JOB_NOT_FOUND: 404,
  ANALYSIS_EXPIRED: 410,
  FORBIDDEN: 403,
  NETWORK_ERROR: 502,
  INTERNAL: 500,
};

/**
 * An error whose message is safe to show to the user. Anything that is not an
 * AppError is reported as INTERNAL with a generic message, so stack traces,
 * provider responses and file paths never reach the client.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(
    code: ErrorCode,
    message: string,
    options: { cause?: unknown; retryAfterSeconds?: number } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function httpStatusFor(code: ErrorCode): number {
  return STATUS[code];
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new AppError("TIMEOUT", "The request timed out.", { cause: error });
  }
  return new AppError("INTERNAL", "An unexpected error occurred.", { cause: error });
}
