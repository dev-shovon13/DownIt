"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import type { AnalysisResult } from "@/types/media";
import { analyze, ApiError } from "@/lib/api/client";
import { UrlForm } from "./url-form";
import { AnalysisError } from "./analysis-error";
import { MediaSkeleton } from "@/components/media/media-skeleton";
import { MediaResult } from "@/components/media/media-result";
import { RecentTickets } from "@/components/history/recent-tickets";

type State =
  | { status: "idle" }
  | { status: "loading"; url: string }
  | { status: "success"; url: string; result: AnalysisResult }
  | { status: "error"; url: string; code: string; message: string };

/**
 * The downloader: a centered link field, then one wide workspace with the
 * result (details beside formats on desktop) and the recent tickets list.
 */
export function Downloader({ children }: { children?: React.ReactNode }) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [prefill, setPrefill] = useState("");
  const controller = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const run = useCallback(async (url: string) => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    setState({ status: "loading", url });
    try {
      const result = await analyze(url, ac.signal);
      if (ac.signal.aborted) return;
      setState({ status: "success", url, result });
    } catch (error) {
      if (ac.signal.aborted) return;
      const err =
        error instanceof ApiError
          ? error
          : new ApiError("INTERNAL", "Something went wrong.", 0);
      setState({ status: "error", url, code: err.code, message: err.message });
    }
  }, []);

  const analyzeAgain = useCallback(
    (url: string) => {
      setPrefill(url);
      void run(url);
      window.scrollTo({
        top: 0,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    },
    [run],
  );

  // Support /?url=… deep links (used by "Analyze again" from /history).
  useEffect(() => {
    const url = new URLSearchParams(window.location.search).get("url");
    if (url) {
      window.history.replaceState(null, "", window.location.pathname);
      queueMicrotask(() => analyzeAgain(url));
    }
  }, [analyzeAgain]);

  // Bring results into view on small screens, where they can start below the fold.
  useEffect(() => {
    if (state.status !== "success" || !resultsRef.current) return;
    const rect = resultsRef.current.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.75) {
      resultsRef.current.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "start",
      });
    }
  }, [state.status]);

  useEffect(() => () => controller.current?.abort(), []);

  return (
    <div>
      <div className="mx-auto max-w-3xl">
        {children}
        <UrlForm
          onAnalyze={(url) => void run(url)}
          onClear={() => {
            controller.current?.abort();
            setState({ status: "idle" });
          }}
          busy={state.status === "loading"}
          defaultUrl={prefill}
        />
      </div>

      <div className="mt-10 space-y-8 sm:mt-14">
        <div ref={resultsRef} className="scroll-mt-20" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            {state.status === "loading" ? <MediaSkeleton key="loading" /> : null}
            {state.status === "error" ? (
              <AnalysisError
                key={`error-${state.code}`}
                code={state.code}
                message={state.message}
                onRetry={() => void run(state.url)}
              />
            ) : null}
            {state.status === "success" ? (
              <MediaResult key={state.result.analysisId} result={state.result} onAnalyzeAgain={analyzeAgain} />
            ) : null}
          </AnimatePresence>
        </div>

        <RecentTickets onAnalyzeAgain={analyzeAgain} />
      </div>
    </div>
  );
}
