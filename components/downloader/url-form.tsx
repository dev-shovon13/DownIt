"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "motion/react";
import { ArrowRight, ClipboardPaste, Link2, Loader2, X, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PlatformIcon } from "@/components/brand/platform-icon";
import { PLATFORM_LABELS, detectPlatform, parseMediaUrl, MAX_URL_LENGTH } from "@/lib/validators/url";
import { cn } from "@/lib/utils";

const schema = z.object({
  url: z.string().superRefine((value, ctx) => {
    const check = parseMediaUrl(value);
    if (!check.ok) ctx.addIssue({ code: "custom", message: check.message });
  }),
});

type FormValues = z.infer<typeof schema>;

export interface UrlFormProps {
  onAnalyze: (url: string) => void;
  onClear?: () => void;
  busy?: boolean;
  /** Error returned by the server for the last analysis, shown under the field. */
  serverError?: string | null;
  defaultUrl?: string;
}

export function UrlForm({ onAnalyze, onClear, busy = false, serverError, defaultUrl = "" }: UrlFormProps) {
  const inputId = useId();
  const errorId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [focused, setFocused] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { url: defaultUrl },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const value = useWatch({ control: form.control, name: "url" }) ?? "";
  const platform = detectPlatform(value);
  const fieldError = form.formState.errors.url?.message ?? pasteError ?? serverError ?? null;

  useEffect(() => {
    if (defaultUrl) form.setValue("url", defaultUrl);
  }, [defaultUrl, form]);

  const submit = form.handleSubmit(({ url }) => {
    setPasteError(null);
    onAnalyze(url.trim());
  });

  async function paste() {
    setPasteError(null);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setPasteError("Your clipboard is empty. Copy a video link first.");
        return;
      }
      form.setValue("url", text.slice(0, MAX_URL_LENGTH), { shouldDirty: true });
      inputRef.current?.focus();
      if (parseMediaUrl(text).ok) void submit();
      else void form.trigger("url");
    } catch {
      setPasteError("Clipboard access was blocked. Paste with Ctrl+V or ⌘V instead.");
      inputRef.current?.focus();
    }
  }

  function clear() {
    form.reset({ url: "" });
    setPasteError(null);
    onClear?.();
    inputRef.current?.focus();
  }

  const { ref: registerRef, ...field } = form.register("url", {
    onChange: () => setPasteError(null),
  });

  return (
    <form onSubmit={submit} noValidate className="w-full" aria-label="Analyze a video link">
      <label htmlFor={inputId} className="sr-only">
        Video link
      </label>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
        <div className="relative flex-1">
          <motion.div
            aria-hidden
            className="pointer-events-none absolute -inset-1 rounded-[calc(var(--radius-xl)+4px)] bg-primary/10"
            initial={false}
            animate={{ opacity: focused && !fieldError ? 1 : 0, scale: focused ? 1 : 0.985 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          />
          <div
            className={cn(
              "relative flex h-13 items-center rounded-xl border bg-card shadow-soft transition-[border-color,box-shadow] duration-200",
              focused ? "border-primary/60" : "border-input",
              fieldError && "border-destructive/70",
            )}
          >
            <span className="flex w-11 shrink-0 items-center justify-center" aria-hidden>
              {platform ? (
                <motion.span key={platform} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                  <PlatformIcon platform={platform} className="size-5" />
                </motion.span>
              ) : (
                <Link2 className="size-[1.125rem] text-muted-foreground" />
              )}
            </span>
            <input
              id={inputId}
              ref={(el) => {
                registerRef(el);
                inputRef.current = el;
              }}
              {...field}
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={MAX_URL_LENGTH}
              placeholder="Paste your YouTube or Facebook link here…"
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? errorId : hintId}
              data-testid="url-input"
              onFocus={() => setFocused(true)}
              onBlur={(e) => {
                setFocused(false);
                void field.onBlur(e);
              }}
              className="h-full min-w-0 flex-1 bg-transparent pr-2 text-base outline-none sm:text-[0.9375rem] placeholder:text-muted-foreground focus-visible:outline-none"
            />
            <div className="flex shrink-0 items-center gap-0.5 pr-1.5">
              {value ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button type="button" variant="ghost" size="icon" className="size-9 rounded-lg text-muted-foreground" onClick={clear} aria-label="Clear link" data-testid="clear-button">
                      <X className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Clear</TooltipContent>
                </Tooltip>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                className="h-9 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:text-foreground"
                onClick={paste}
                aria-label="Paste link from clipboard"
                data-testid="paste-button"
              >
                <ClipboardPaste className="size-4" />
                <span className="hidden text-sm sm:inline">Paste</span>
              </Button>
            </div>
          </div>
        </div>
        <Button
          type="submit"
          disabled={busy || !value.trim()}
          aria-busy={busy || undefined}
          data-testid="analyze-button"
          className={cn(
            "h-13 gap-2 rounded-xl px-5 text-[0.9375rem] font-semibold shadow-soft sm:min-w-40",
            fieldError && !busy && "ring-2 ring-destructive/30",
          )}
        >
          {busy ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Analyzing…
            </>
          ) : (
            <>
              Analyze Video
              <ArrowRight className="size-4 transition-transform group-hover/button:translate-x-0.5" aria-hidden />
            </>
          )}
        </Button>
      </div>

      <div className="mt-2.5 min-h-5 text-sm">
        {fieldError ? (
          <p id={errorId} role="alert" className="flex items-start gap-1.5 text-destructive-foreground" data-testid="url-error">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {fieldError}
          </p>
        ) : (
          <p id={hintId} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground" data-testid="platform-indicators">
            <span>Works with</span>
            {(["youtube", "facebook"] as const).map((p) => (
              <span
                key={p}
                className={cn(
                  "inline-flex items-center gap-1.5 font-medium transition-colors",
                  platform === p ? "text-foreground" : "text-muted-foreground",
                )}
                data-active={platform === p || undefined}
              >
                <PlatformIcon platform={p} className="size-4" />
                {PLATFORM_LABELS[p]}
              </span>
            ))}
            <span className="hidden md:inline">· videos, Shorts, Reels and share links</span>
          </p>
        )}
      </div>
    </form>
  );
}
