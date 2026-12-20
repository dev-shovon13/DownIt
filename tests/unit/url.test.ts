import { describe, expect, it } from "vitest";
import { detectPlatform, normalizeUrlInput, parseMediaUrl } from "@/lib/validators/url";

const ok = (raw: string) => {
  const r = parseMediaUrl(raw);
  if (!r.ok) throw new Error(`expected ok for ${raw}: ${r.code} ${r.message}`);
  return r.ref;
};
const err = (raw: unknown) => {
  const r = parseMediaUrl(raw);
  if (r.ok) throw new Error(`expected error for ${String(raw)}`);
  return r;
};

describe("YouTube URL detection", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video"],
    ["https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123", "video"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "video"],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", "video"],
    ["https://youtu.be/dQw4w9WgXcQ", "video"],
    ["https://youtu.be/dQw4w9WgXcQ?si=AbCdEf123", "video"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "short"],
    ["https://youtube.com/shorts/dQw4w9WgXcQ?feature=share", "short"],
    ["https://www.youtube.com/live/dQw4w9WgXcQ", "live"],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ", "video"],
    ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "video"],
  ])("accepts %s", (url, kind) => {
    const ref = ok(url);
    expect(ref.platform).toBe("youtube");
    expect(ref.kind).toBe(kind);
    if (ref.platform === "youtube") expect(ref.videoId).toBe("dQw4w9WgXcQ");
  });

  it("builds canonical URLs", () => {
    expect(ok("https://youtu.be/dQw4w9WgXcQ?si=x").canonicalUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(ok("https://youtube.com/shorts/dQw4w9WgXcQ").canonicalUrl).toBe("https://www.youtube.com/shorts/dQw4w9WgXcQ");
  });

  it("rejects invalid video IDs", () => {
    expect(err("https://www.youtube.com/watch?v=short").code).toBe("INVALID_URL");
    expect(err("https://youtu.be/has%20space0").code).toBe("INVALID_URL");
  });

  it("explains playlists and channels", () => {
    expect(err("https://www.youtube.com/playlist?list=PL123").code).toBe("UNSUPPORTED_URL");
    expect(err("https://www.youtube.com/@SomeChannel").message).toMatch(/channel/i);
    expect(err("https://www.youtube.com/channel/UC123").code).toBe("UNSUPPORTED_URL");
    expect(err("https://www.youtube.com/").code).toBe("UNSUPPORTED_URL");
  });
});

describe("Facebook URL detection", () => {
  it.each([
    ["https://www.facebook.com/watch/?v=10153231379946729", "video"],
    ["https://www.facebook.com/watch?v=10153231379946729", "video"],
    ["https://m.facebook.com/watch/?v=10153231379946729", "video"],
    ["https://www.facebook.com/SomePage/videos/10153231379946729/", "video"],
    ["https://www.facebook.com/SomePage/videos/a-nice-slug/10153231379946729", "video"],
    ["https://www.facebook.com/video.php?v=10153231379946729", "video"],
    ["https://www.facebook.com/reel/10153231379946729", "reel"],
  ])("accepts %s", (url, kind) => {
    const ref = ok(url);
    expect(ref.platform).toBe("facebook");
    expect(ref.kind).toBe(kind);
    expect(ref.platform === "facebook" && ref.videoId).toBe("10153231379946729");
  });

  it.each(["https://fb.watch/abcDEF123/", "https://www.facebook.com/share/v/1AbCdEfGh/", "https://www.facebook.com/share/r/1AbCdEfGh/"])(
    "accepts short link %s for server-side resolution",
    (url) => {
      const ref = ok(url);
      expect(ref.kind).toBe("short-link");
      expect(ref.platform === "facebook" && ref.videoId).toBeNull();
    },
  );

  it("rejects non-video Facebook pages", () => {
    expect(err("https://www.facebook.com/SomePage").code).toBe("UNSUPPORTED_URL");
    expect(err("https://www.facebook.com/watch/?v=notanumber").code).toBe("UNSUPPORTED_URL");
    expect(err("https://www.facebook.com/photo.php?fbid=123456").code).toBe("UNSUPPORTED_URL");
  });
});

describe("unsupported and invalid input", () => {
  it("rejects empty input", () => {
    expect(err("").code).toBe("EMPTY");
    expect(err("   ").code).toBe("EMPTY");
    expect(err(undefined).code).toBe("EMPTY");
    expect(err(42).code).toBe("EMPTY");
  });

  it("rejects other platforms and arbitrary URLs", () => {
    expect(err("https://vimeo.com/12345").code).toBe("UNSUPPORTED_PLATFORM");
    expect(err("https://example.com/watch?v=dQw4w9WgXcQ").code).toBe("UNSUPPORTED_PLATFORM");
    expect(err("http://169.254.169.254/latest/meta-data").code).toBe("UNSUPPORTED_PLATFORM");
    expect(err("http://localhost:3000/").code).toBe("INVALID_URL");
  });

  it("rejects lookalike hosts", () => {
    expect(err("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ").code).toBe("UNSUPPORTED_PLATFORM");
    expect(err("https://notyoutube.com/watch?v=dQw4w9WgXcQ").code).toBe("UNSUPPORTED_PLATFORM");
    expect(err("https://facebook.com.evil.example/watch?v=123456789").code).toBe("UNSUPPORTED_PLATFORM");
  });

  it("rejects dangerous schemes, credentials and ports", () => {
    expect(err("javascript:alert(1)").code).toBe("INVALID_URL");
    expect(err("file:///etc/passwd").code).toBe("INVALID_URL");
    expect(err("ftp://youtube.com/watch?v=dQw4w9WgXcQ").code).toBe("INVALID_URL");
    expect(err("https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ").code).toBe("INVALID_URL");
    expect(err("https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ").code).toBe("INVALID_URL");
  });

  it("rejects non-URLs and overlong input", () => {
    expect(err("not a link").code).toBe("INVALID_URL");
    expect(err(`https://youtu.be/${"a".repeat(3000)}`).code).toBe("INVALID_URL");
  });

  it("accepts scheme-less links", () => {
    expect(normalizeUrlInput("youtu.be/dQw4w9WgXcQ")).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(ok("www.youtube.com/watch?v=dQw4w9WgXcQ").platform).toBe("youtube");
    expect(ok("  https://youtu.be/dQw4w9WgXcQ  ").platform).toBe("youtube");
  });
});

describe("detectPlatform", () => {
  it("identifies platforms for UI hints", () => {
    expect(detectPlatform("https://youtu.be/x")).toBe("youtube");
    expect(detectPlatform("fb.watch/abc")).toBe("facebook");
    expect(detectPlatform("https://vimeo.com/1")).toBeNull();
    expect(detectPlatform("garbage")).toBeNull();
  });
});
