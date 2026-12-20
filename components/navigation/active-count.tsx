"use client";

import { useDownloads } from "@/lib/stores/downloads-store";
import { isActive } from "@/lib/jobs/status";
import { cn } from "@/lib/utils";

/** Number of this browser's tickets still queued or being prepared. */
export function useActiveCount() {
  return useDownloads(
    (s) =>
      s.order.filter((id) => {
        const status = s.jobs[id]?.status;
        return status ? isActive(status) : false;
      }).length,
  );
}

export function ActiveCount({ className }: { className?: string }) {
  const count = useActiveCount();
  if (!count) return null;
  return (
    <span
      className={cn(
        "inline-flex min-w-4.5 items-center justify-center rounded-full bg-primary px-1 font-mono text-[0.625rem] leading-4.5 font-semibold text-primary-foreground tabular-nums",
        className,
      )}
    >
      <span className="sr-only">, </span>
      {count}
      <span className="sr-only"> in progress</span>
    </span>
  );
}
