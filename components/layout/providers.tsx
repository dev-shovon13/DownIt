"use client";

import type { ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { MotionConfig } from "motion/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { JobPoller } from "@/components/downloads/job-poller";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="downit-theme" disableTransitionOnChange>
      <MotionConfig reducedMotion="user">
        <TooltipProvider delayDuration={300}>
          {children}
          <JobPoller />
          <Toaster
            position="top-right"
            closeButton
            // Just below the sticky header (h-14 desktop, h-13 + safe area on phones).
            offset={{ top: "4.25rem", right: "1.25rem" }}
            mobileOffset={{ top: "calc(3.25rem + env(safe-area-inset-top) + 0.5rem)", left: "0.75rem", right: "0.75rem" }}
          />
        </TooltipProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
