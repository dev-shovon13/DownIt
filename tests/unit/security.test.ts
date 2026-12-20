import { describe, expect, it } from "vitest";
import { embeddedIPv4, isPublicAddress } from "@/lib/security/ip";
import { assertSafeUrl, BlockedRequestError, hostAllowed } from "@/lib/security/safe-fetch";
import { createRateLimiter } from "@/lib/security/rate-limit";
import { fileToken, sign, unsign, verifyFileToken } from "@/lib/security/signing";

describe("isPublicAddress (SSRF guard)", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "64:ff9b::10.0.0.1",
    "2002:0a00:0001::1",
    "not-an-ip",
  ])("blocks %s", (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(["8.8.8.8", "142.250.72.14", "157.240.22.35", "2607:f8b0:4005:80a::200e", "::ffff:8.8.8.8"])(
    "allows %s",
    (ip) => expect(isPublicAddress(ip)).toBe(true),
  );

  it("extracts embedded IPv4", () => {
    expect(embeddedIPv4("::ffff:10.0.0.1")).toBe("10.0.0.1");
    expect(embeddedIPv4("::ffff:0a00:0001")).toBe("10.0.0.1");
    expect(embeddedIPv4("2002:c0a8:0101::")).toBe("192.168.1.1");
    expect(embeddedIPv4("2001:db8::1")).toBeNull();
  });
});

describe("host allowlist", () => {
  it("matches exact and suffix rules", () => {
    expect(hostAllowed("graph.facebook.com", ["graph.facebook.com"])).toBe(true);
    expect(hostAllowed("video.xx.fbcdn.net", [".fbcdn.net"])).toBe(true);
    expect(hostAllowed("fbcdn.net", [".fbcdn.net"])).toBe(true);
    expect(hostAllowed("evilfbcdn.net", [".fbcdn.net"])).toBe(false);
    expect(hostAllowed("fbcdn.net.evil.com", [".fbcdn.net"])).toBe(false);
    expect(hostAllowed("GRAPH.FACEBOOK.COM.", ["graph.facebook.com"])).toBe(true);
  });

  it("rejects unsafe URLs before any request", () => {
    const hosts = ["www.youtube.com"];
    expect(() => assertSafeUrl("http://www.youtube.com/", hosts)).toThrow(BlockedRequestError);
    expect(() => assertSafeUrl("https://127.0.0.1/", ["127.0.0.1"])).toThrow(/IP literals/);
    expect(() => assertSafeUrl("https://[::1]/", ["::1"])).toThrow(BlockedRequestError);
    expect(() => assertSafeUrl("https://evil.com/", hosts)).toThrow(/allowlist/);
    expect(() => assertSafeUrl("https://a:b@www.youtube.com/", hosts)).toThrow(/Credentials/);
    expect(() => assertSafeUrl("https://www.youtube.com:444/", hosts)).toThrow(/port/);
    expect(assertSafeUrl("https://www.youtube.com/oembed", hosts).hostname).toBe("www.youtube.com");
  });
});

describe("rate limiter", () => {
  it("allows up to the limit then blocks with retry-after", () => {
    let t = 1_000_000;
    const rl = createRateLimiter(3, 60_000, () => t);
    expect(rl.hit("a").allowed).toBe(true);
    expect(rl.hit("a").allowed).toBe(true);
    expect(rl.hit("a").allowed).toBe(true);
    const blocked = rl.hit("a");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(rl.hit("b").allowed).toBe(true); // keys are independent
    t += 120_001;
    expect(rl.hit("a").allowed).toBe(true);
  });

  it("weights the previous window (sliding estimate)", () => {
    let t = 0;
    const rl = createRateLimiter(2, 1000, () => t);
    rl.hit("k");
    rl.hit("k");
    t = 1100; // just into the next window: previous window still weighs ~90%
    expect(rl.hit("k").allowed).toBe(false);
    t = 1950;
    expect(rl.hit("k").allowed).toBe(true);
  });
});

describe("signing", () => {
  const secret = Buffer.alloc(32, 7);

  it("round-trips signed values and rejects tampering", () => {
    const signed = sign("owner123", secret);
    expect(unsign(signed, secret)).toBe("owner123");
    expect(unsign(signed.replace("owner123", "owner124"), secret)).toBeNull();
    expect(unsign("owner123", secret)).toBeNull();
    expect(unsign(signed, Buffer.alloc(32, 8))).toBeNull();
  });

  it("binds file tokens to job id and expiry", () => {
    const exp = Date.now() + 60_000;
    const token = fileToken("job-abcdefgh", exp, secret);
    expect(verifyFileToken("job-abcdefgh", token, Date.now(), secret)).toBe(true);
    expect(verifyFileToken("job-other", token, Date.now(), secret)).toBe(false);
    expect(verifyFileToken("job-abcdefgh", token, exp + 2000, secret)).toBe(false);
    expect(verifyFileToken("job-abcdefgh", "garbage", Date.now(), secret)).toBe(false);
    const [e, sig] = token.split(".");
    const extended = `${(Number.parseInt(e, 36) + 3600).toString(36)}.${sig}`;
    expect(verifyFileToken("job-abcdefgh", extended, Date.now(), secret)).toBe(false);
  });
});
