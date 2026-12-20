"use client";

import { useEffect, useState } from "react";

/** Current time, refreshed every `intervalMs`; drives expiry countdowns. */
export function useNow(intervalMs = 30_000): number {
  // 0 until mounted: reading the clock during render would block prerendering.
  // Job data is only fetched after mount, so nothing time-dependent renders before this.
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
