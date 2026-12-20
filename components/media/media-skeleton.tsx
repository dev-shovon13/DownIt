import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors MediaResult's layout so nothing jumps when real data lands. */
export function MediaSkeleton() {
  return (
    <section
      className="overflow-hidden rounded-2xl border bg-card shadow-raised"
      aria-busy="true"
      aria-label="Analyzing video"
      data-testid="media-skeleton"
    >
      <div className="lg:grid lg:grid-cols-[19rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:gap-5 sm:p-5 lg:flex-col lg:gap-4 lg:border-r lg:border-border/70">
        <Skeleton className="aspect-video w-full shrink-0 rounded-lg sm:w-60 lg:w-full" />
        <div className="flex-1 space-y-2.5 pt-0.5">
          <Skeleton className="h-5 w-11/12" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-3 h-3 w-48" />
        </div>
      </div>
      <div className="min-w-0">
      <div className="border-t border-border/70 px-4 pt-3 sm:px-5 lg:border-t-0 lg:pt-5">
        <Skeleton className="h-10 w-full rounded-lg sm:w-80" />
      </div>
      <div className="p-4 sm:p-5">
        <div className="hidden grid-cols-[minmax(0,1fr)_5.5rem_9rem] gap-3 border-b border-border/70 pb-2.5 sm:grid">
          <Skeleton className="h-3 w-14" />
          <Skeleton className="ml-auto h-3 w-8" />
        </div>
        <ul className="divide-y divide-border/70">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_5.5rem_9rem] sm:first:pt-3"
            >
              <div className="space-y-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="ml-auto hidden h-3 w-14 sm:block" />
              <Skeleton className="ml-auto h-9 w-28 rounded-lg" />
            </li>
          ))}
        </ul>
      </div>
      </div>
      </div>
      <p className="sr-only" role="status">
        Analyzing video…
      </p>
    </section>
  );
}
