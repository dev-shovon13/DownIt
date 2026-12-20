/**
 * Error vocabulary shared by API and UI. The API sends `code` + a safe
 * `message`; the UI maps the code to a title and a recovery hint.
 */
export const ERROR_CODES = [
  "BAD_REQUEST",
  "INVALID_URL",
  "UNSUPPORTED_PLATFORM",
  "UNSUPPORTED_URL",
  "PRIVATE_CONTENT",
  "NOT_FOUND",
  "RESTRICTED",
  "PROVIDER_NOT_CONFIGURED",
  "PROVIDER_ERROR",
  "RATE_LIMITED",
  "TIMEOUT",
  "FORMAT_UNAVAILABLE",
  "CAPTIONS_UNAVAILABLE",
  "FILE_TOO_LARGE",
  "PROCESSING_FAILED",
  "EXPIRED",
  "JOB_NOT_FOUND",
  "ANALYSIS_EXPIRED",
  "FORBIDDEN",
  "NETWORK_ERROR",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorCopy {
  title: string;
  hint: string;
}

export const ERROR_COPY: Record<ErrorCode, ErrorCopy> = {
  BAD_REQUEST: {
    title: "Something in that request wasn't right",
    hint: "Reload the page and try again.",
  },
  INVALID_URL: {
    title: "That link isn't valid",
    hint: "Copy the full address from your browser or the platform's Share button.",
  },
  UNSUPPORTED_PLATFORM: {
    title: "That site isn't supported",
    hint: "DownIt works with YouTube and Facebook video links.",
  },
  UNSUPPORTED_URL: {
    title: "That link isn't a single video",
    hint: "Open the video itself and copy its link.",
  },
  PRIVATE_CONTENT: {
    title: "This video is private",
    hint: "DownIt can't open private videos. If it's yours, make it public or unlisted first.",
  },
  NOT_FOUND: {
    title: "This video isn't available",
    hint: "It may have been deleted, or the link may be wrong.",
  },
  RESTRICTED: {
    title: "This video is restricted",
    hint: "Age, region or owner restrictions stop it from being retrieved. DownIt doesn't bypass them.",
  },
  PROVIDER_NOT_CONFIGURED: {
    title: "This platform isn't connected yet",
    hint: "The server needs credentials for this platform. See the README to set them up.",
  },
  PROVIDER_ERROR: {
    title: "The platform didn't respond properly",
    hint: "This is usually temporary. Try again in a minute.",
  },
  RATE_LIMITED: {
    title: "Too many requests",
    hint: "Wait a moment, then try again.",
  },
  TIMEOUT: {
    title: "The platform took too long to respond",
    hint: "Try again in a minute.",
  },
  FORMAT_UNAVAILABLE: {
    title: "That format isn't available",
    hint: "Analyze the link again and pick another option.",
  },
  CAPTIONS_UNAVAILABLE: {
    title: "Captions aren't available",
    hint: "This video has no caption tracks that can be retrieved.",
  },
  FILE_TOO_LARGE: {
    title: "The file is too large",
    hint: "It's bigger than this server allows. Try a lower quality.",
  },
  PROCESSING_FAILED: {
    title: "Preparing the file failed",
    hint: "Try again. If it keeps failing, the source may have changed.",
  },
  EXPIRED: {
    title: "This file has expired",
    hint: "Files are kept for a limited time. Prepare it again from the original link.",
  },
  JOB_NOT_FOUND: {
    title: "That download no longer exists",
    hint: "It may have been removed from your history.",
  },
  ANALYSIS_EXPIRED: {
    title: "This analysis is out of date",
    hint: "Analyze the link again to refresh the available formats.",
  },
  FORBIDDEN: {
    title: "You don't have access to that",
    hint: "Downloads are tied to the browser that created them.",
  },
  NETWORK_ERROR: {
    title: "Can't reach DownIt",
    hint: "Check your connection and try again.",
  },
  INTERNAL: {
    title: "Something went wrong on our side",
    hint: "Try again in a moment.",
  },
};

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

export function copyFor(code: string): ErrorCopy {
  return isErrorCode(code) ? ERROR_COPY[code] : ERROR_COPY.INTERNAL;
}
