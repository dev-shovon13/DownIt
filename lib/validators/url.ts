/**
 * Media URL parsing and validation. Pure and isomorphic: used by the URL input
 * for instant feedback and by the API as the authoritative server-side check.
 *
 * Only an explicit allowlist of hosts and path shapes is accepted. Anything
 * else is rejected before any network request is made.
 */
import type { Platform } from "@/types/media";

export const MAX_URL_LENGTH = 2048;

export type YouTubeRef = {
  platform: "youtube";
  kind: "video" | "short" | "live";
  videoId: string;
  canonicalUrl: string;
};

export type FacebookRef =
  | {
      platform: "facebook";
      kind: "video" | "reel";
      videoId: string;
      canonicalUrl: string;
    }
  | {
      /** fb.watch / share links: the numeric id must be resolved server-side. */
      platform: "facebook";
      kind: "short-link";
      videoId: null;
      canonicalUrl: string;
    };

export type MediaRef = YouTubeRef | FacebookRef;

export type UrlErrorCode =
  | "EMPTY"
  | "INVALID_URL"
  | "UNSUPPORTED_PLATFORM"
  | "UNSUPPORTED_URL";

export type UrlCheck =
  | { ok: true; ref: MediaRef }
  | { ok: false; code: UrlErrorCode; message: string; platform: Platform | null };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const FB_ID = /^\d{5,25}$/;
const FB_SHORT = /^[A-Za-z0-9_-]{4,40}$/;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);
const YOUTUBE_SHORT_HOSTS = new Set(["youtu.be", "www.youtu.be"]);

const FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "web.facebook.com",
  "mbasic.facebook.com",
  "business.facebook.com",
]);
const FACEBOOK_SHORT_HOSTS = new Set(["fb.watch", "www.fb.watch"]);

/** Every host that DownIt will ever accept as user input. */
export const ACCEPTED_INPUT_HOSTS: ReadonlySet<string> = new Set([
  ...YOUTUBE_HOSTS,
  ...YOUTUBE_SHORT_HOSTS,
  ...FACEBOOK_HOSTS,
  ...FACEBOOK_SHORT_HOSTS,
]);

function fail(
  code: UrlErrorCode,
  message: string,
  platform: Platform | null = null,
): UrlCheck {
  return { ok: false, code, message, platform };
}

/** Adds https:// to scheme-less input such as "youtu.be/abc". */
export function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  if (/^(www\.|m\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

/** Best-effort platform guess for UI hints; never used for authorization. */
export function detectPlatform(raw: string): Platform | null {
  let url: URL;
  try {
    url = new URL(normalizeUrlInput(raw));
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host) || YOUTUBE_SHORT_HOSTS.has(host)) return "youtube";
  if (FACEBOOK_HOSTS.has(host) || FACEBOOK_SHORT_HOSTS.has(host)) return "facebook";
  return null;
}

function pathParts(url: URL): string[] {
  return url.pathname.split("/").filter(Boolean);
}

function parseYouTube(url: URL): UrlCheck {
  const host = url.hostname.toLowerCase();
  const parts = pathParts(url);
  let videoId: string | null = null;
  let kind: YouTubeRef["kind"] = "video";

  if (YOUTUBE_SHORT_HOSTS.has(host)) {
    videoId = parts[0] ?? null;
  } else if (parts[0] === "watch" && parts.length === 1) {
    videoId = url.searchParams.get("v");
  } else if (parts[0] === "shorts" && parts.length >= 2) {
    videoId = parts[1];
    kind = "short";
  } else if (parts[0] === "live" && parts.length >= 2) {
    videoId = parts[1];
    kind = "live";
  } else if ((parts[0] === "embed" || parts[0] === "v") && parts.length >= 2) {
    videoId = parts[1];
  } else if (parts[0] === "playlist") {
    return fail(
      "UNSUPPORTED_URL",
      "Playlists aren't supported. Paste a link to a single video.",
      "youtube",
    );
  } else if (
    parts[0]?.startsWith("@") ||
    parts[0] === "channel" ||
    parts[0] === "c" ||
    parts[0] === "user"
  ) {
    return fail(
      "UNSUPPORTED_URL",
      "That's a channel link. Paste a link to a single video.",
      "youtube",
    );
  }

  if (!videoId) {
    return fail(
      "UNSUPPORTED_URL",
      "This YouTube link doesn't point to a video.",
      "youtube",
    );
  }
  if (!YT_ID.test(videoId)) {
    return fail(
      "INVALID_URL",
      "This YouTube link has an invalid video ID. Check that the whole link was copied.",
      "youtube",
    );
  }
  const canonicalUrl =
    kind === "short"
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;
  return { ok: true, ref: { platform: "youtube", kind, videoId, canonicalUrl } };
}

function parseFacebook(url: URL): UrlCheck {
  const host = url.hostname.toLowerCase();
  const parts = pathParts(url);
  const unsupported = () =>
    fail(
      "UNSUPPORTED_URL",
      "This Facebook link doesn't point to a video. Open the video and copy its link.",
      "facebook",
    );

  if (FACEBOOK_SHORT_HOSTS.has(host)) {
    const code = parts[0];
    if (!code || !FB_SHORT.test(code)) return unsupported();
    return {
      ok: true,
      ref: {
        platform: "facebook",
        kind: "short-link",
        videoId: null,
        canonicalUrl: `https://fb.watch/${code}/`,
      },
    };
  }

  const video = (id: string | null | undefined, kind: "video" | "reel" = "video"): UrlCheck => {
    if (!id || !FB_ID.test(id)) return unsupported();
    const canonicalUrl =
      kind === "reel"
        ? `https://www.facebook.com/reel/${id}`
        : `https://www.facebook.com/watch/?v=${id}`;
    return { ok: true, ref: { platform: "facebook", kind, videoId: id, canonicalUrl } };
  };

  // /watch?v=ID and /watch/?v=ID
  if (parts[0] === "watch") return video(url.searchParams.get("v"));
  // /video.php?v=ID
  if (parts[0] === "video.php") return video(url.searchParams.get("v"));
  // /reel/ID
  if (parts[0] === "reel" && parts.length >= 2) return video(parts[1], "reel");
  // /share/v/CODE or /share/r/CODE
  if (parts[0] === "share" && (parts[1] === "v" || parts[1] === "r") && parts[2]) {
    if (!FB_SHORT.test(parts[2])) return unsupported();
    return {
      ok: true,
      ref: {
        platform: "facebook",
        kind: "short-link",
        videoId: null,
        canonicalUrl: `https://www.facebook.com/share/${parts[1]}/${parts[2]}/`,
      },
    };
  }
  // /{page}/videos/{ID} or /{page}/videos/{slug}/{ID}
  const videosIdx = parts.indexOf("videos");
  if (videosIdx >= 0) {
    const after = parts.slice(videosIdx + 1);
    const id = [...after].reverse().find((p) => FB_ID.test(p));
    return video(id);
  }
  return unsupported();
}

/** Validates user input and returns a normalized media reference. */
export function parseMediaUrl(raw: unknown): UrlCheck {
  if (typeof raw !== "string" || raw.trim() === "") {
    return fail("EMPTY", "Paste a YouTube or Facebook video link.");
  }
  if (raw.length > MAX_URL_LENGTH) {
    return fail("INVALID_URL", "That link is too long to be a video URL.");
  }
  const normalized = normalizeUrlInput(raw);
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return fail("INVALID_URL", "That doesn't look like a link. Paste the full video URL.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return fail("INVALID_URL", "Only web links (https://) are supported.");
  }
  if (url.username || url.password) {
    return fail("INVALID_URL", "Links with embedded credentials aren't accepted.");
  }
  if (url.port && url.port !== "443" && url.port !== "80") {
    return fail("INVALID_URL", "Links with custom ports aren't accepted.");
  }
  const host = url.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host) || YOUTUBE_SHORT_HOSTS.has(host)) return parseYouTube(url);
  if (FACEBOOK_HOSTS.has(host) || FACEBOOK_SHORT_HOSTS.has(host)) return parseFacebook(url);
  return fail(
    "UNSUPPORTED_PLATFORM",
    "DownIt works with YouTube and Facebook video links only.",
  );
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: "YouTube",
  facebook: "Facebook",
};
