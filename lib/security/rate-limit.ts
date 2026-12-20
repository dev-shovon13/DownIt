/**
 * Fixed-window-with-sliding-estimate rate limiter, in memory. Fine for a
 * single Node process; swap for Redis (same interface) when running several
 * web instances behind a load balancer.
 */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  hit(key: string): RateLimitResult;
}

interface Window {
  start: number;
  count: number;
  prev: number;
}

export function createRateLimiter(limit: number, windowMs = 60_000, now = () => Date.now()): RateLimiter {
  const windows = new Map<string, Window>();
  let lastSweep = now();

  function sweep(t: number) {
    if (t - lastSweep < windowMs) return;
    lastSweep = t;
    for (const [key, w] of windows) if (t - w.start > windowMs * 2) windows.delete(key);
  }

  return {
    hit(key) {
      const t = now();
      sweep(t);
      let w = windows.get(key);
      if (!w) {
        w = { start: t, count: 0, prev: 0 };
        windows.set(key, w);
      }
      const elapsed = t - w.start;
      if (elapsed >= windowMs) {
        w.prev = elapsed >= windowMs * 2 ? 0 : w.count;
        w.start = elapsed >= windowMs * 2 ? t : w.start + windowMs;
        w.count = 0;
      }
      const weight = 1 - (t - w.start) / windowMs;
      const estimated = w.prev * weight + w.count;
      if (estimated + 1 > limit) {
        const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (t - w.start)) / 1000));
        return { allowed: false, remaining: 0, retryAfterSeconds };
      }
      w.count += 1;
      return { allowed: true, remaining: Math.max(0, Math.floor(limit - estimated - 1)), retryAfterSeconds: 0 };
    },
  };
}

const registry = new Map<string, RateLimiter>();

/** Process-wide named limiter (one per endpoint). */
export function limiter(name: string, limit: number): RateLimiter {
  let l = registry.get(name);
  if (!l) {
    l = createRateLimiter(limit);
    registry.set(name, l);
  }
  return l;
}
