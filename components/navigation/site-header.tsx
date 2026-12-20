"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/brand/logo";
import { ThemeToggle } from "./theme-toggle";
import { ActiveCount } from "./active-count";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Download" },
  { href: "/history", label: "History" },
  { href: "/about", label: "About" },
] as const;

/**
 * Desktop: header with inline navigation.
 * Phone: a compact app bar (brand + theme); navigation lives in the bottom tab bar.
 */
export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="app-chrome sticky top-0 z-40 border-b border-border/70 bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-13 max-w-5xl items-center justify-between gap-4 px-4 sm:h-14 sm:px-6">
        <Link href="/" className="rounded-md" aria-label="DownIt home">
          <Wordmark />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 sm:flex">
          {LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                  active && "text-foreground",
                )}
              >
                {link.label}
                {link.href === "/history" ? <ActiveCount className="ml-1.5" /> : null}
              </Link>
            );
          })}
          <span className="mx-1.5 h-5 w-px bg-border" aria-hidden />
          <ThemeToggle />
        </nav>

        <div className="-mr-1.5 sm:hidden">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
