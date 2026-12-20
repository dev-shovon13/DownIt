"use client";

import { motion } from "motion/react";
import {
  Ban,
  CircleAlert,
  Clock3,
  EyeOff,
  Link2Off,
  PlugZap,
  RotateCw,
  SearchX,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyFor, type ErrorCode } from "@/lib/errors/codes";

const ICONS: Partial<Record<ErrorCode, LucideIcon>> = {
  INVALID_URL: Link2Off,
  UNSUPPORTED_PLATFORM: Link2Off,
  UNSUPPORTED_URL: Link2Off,
  PRIVATE_CONTENT: EyeOff,
  NOT_FOUND: SearchX,
  RESTRICTED: Ban,
  PROVIDER_NOT_CONFIGURED: PlugZap,
  RATE_LIMITED: Clock3,
  TIMEOUT: Clock3,
  NETWORK_ERROR: WifiOff,
};

const RETRYABLE = new Set(["PROVIDER_ERROR", "RATE_LIMITED", "TIMEOUT", "NETWORK_ERROR", "INTERNAL"]);

export function AnalysisError({
  code,
  message,
  onRetry,
}: {
  code: string;
  message: string;
  onRetry?: () => void;
}) {
  const copy = copyFor(code);
  const Icon = ICONS[code as ErrorCode] ?? CircleAlert;
  const showMessage = message && message !== copy.title;

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      role="alert"
      aria-labelledby="analysis-error-title"
      className="flex flex-col gap-4 rounded-2xl border border-destructive/25 bg-card p-5 shadow-soft sm:flex-row sm:items-start"
      data-testid="analysis-error"
      data-code={code}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10">
        <Icon className="size-5 text-destructive-foreground" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 id="analysis-error-title" className="font-semibold tracking-[-0.01em]">
          {copy.title}
        </h2>
        {showMessage ? <p className="text-sm text-foreground/85">{message}</p> : null}
        <p className="text-sm text-muted-foreground">{copy.hint}</p>
      </div>
      {onRetry && RETRYABLE.has(code) ? (
        <Button variant="outline" className="h-9 gap-1.5 self-start rounded-lg" onClick={onRetry} data-testid="analysis-retry">
          <RotateCw className="size-4" aria-hidden />
          Try again
        </Button>
      ) : null}
    </motion.section>
  );
}
