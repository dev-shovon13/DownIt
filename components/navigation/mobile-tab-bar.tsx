"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { ArrowDownToLine, History, Info, type LucideIcon } from "lucide-react";
import { ActiveCount } from "./active-count";
import { cn } from "@/lib/utils";

interface Tab {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Other routes that live under this tab. */
  also?: readonly string[];
}

const TABS: readonly Tab[] = [
  { href: "/", label: "Download", icon: ArrowDownToLine },
  { href: "/history", label: "History", icon: History },
  { href: "/about", label: "About", icon: Info, also: ["/privacy", "/terms"] },
];

/** Phone-only bottom tab bar: the app's primary navigation below the sm breakpoint. */
export function MobileTabBar() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile"
      data-testid="tab-bar"
      className="app-chrome fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl supports-[backdrop-filter]:bg-background/88 sm:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-md grid-cols-3 px-2">
        {TABS.map((tab) => {
          const active = pathname === tab.href || Boolean(tab.also?.includes(pathname));
          const Icon = tab.icon;
          return (
            <li key={tab.href} className="flex">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 touch-manipulation flex-col items-center justify-center gap-1 rounded-xl text-[0.6875rem] font-medium text-muted-foreground transition-[color,transform] duration-150 active:scale-[0.94]",
                  active && "text-foreground",
                )}
              >
                <span className="relative flex h-8 w-14 items-center justify-center">
                  {active ? (
                    <motion.span
                      layoutId="tab-bar-pill"
                      aria-hidden
                      className="absolute inset-0 rounded-full bg-primary/12"
                      transition={{ type: "spring", bounce: 0.18, duration: 0.45 }}
                    />
                  ) : null}
                  <Icon
                    aria-hidden
                    className={cn("relative size-5", active && "text-primary")}
                    strokeWidth={active ? 2.25 : 1.75}
                  />
                  {tab.href === "/history" ? (
                    <ActiveCount className="absolute -top-0.5 right-1 ring-2 ring-background" />
                  ) : null}
                </span>
                <span>{tab.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
