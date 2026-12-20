import Link from "next/link";
import { Wordmark } from "@/components/brand/logo";

export function SiteFooter() {
  return (
    <footer className="mt-auto hidden border-t border-border/70 sm:block">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="max-w-sm space-y-2">
          <Wordmark className="text-base" />
          <p className="text-sm leading-relaxed text-muted-foreground">
            No sign-in, no cookies, nothing private or restricted. Download only what you own or are authorized to
            use.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link className="text-muted-foreground hover:text-foreground" href="/history">
            History
          </Link>
          <Link className="text-muted-foreground hover:text-foreground" href="/about">
            About
          </Link>
          <Link className="text-muted-foreground hover:text-foreground" href="/privacy">
            Privacy
          </Link>
          <Link className="text-muted-foreground hover:text-foreground" href="/terms">
            Terms
          </Link>
        </nav>
      </div>
    </footer>
  );
}
