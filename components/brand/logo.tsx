import { cn } from "@/lib/utils";

/** DownIt mark: a claim-ticket stub with a punched notch and a down stroke. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" aria-hidden className={cn("size-7", className)}>
      <path
        d="M7 3h14a4 4 0 0 1 4 4v5.2a2.8 2.8 0 0 0 0 5.6V21a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-3.2a2.8 2.8 0 0 0 0-5.6V7a4 4 0 0 1 4-4Z"
        className="fill-primary"
      />
      <path
        d="M14 8.5v9m0 0-3.6-3.6M14 17.5l3.6-3.6"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M10 21h8" className="stroke-primary-foreground" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-[1.0625rem] font-semibold tracking-[-0.02em]", className)}>
      <LogoMark className="size-6" />
      <span>
        Down<span className="text-primary">It</span>
      </span>
    </span>
  );
}
