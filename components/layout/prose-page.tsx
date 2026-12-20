import type { ReactNode } from "react";

export function ProsePage({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <article className="mx-auto w-full max-w-2xl px-4 pt-7 pb-12 sm:px-6 sm:pt-14 sm:pb-20">
      <header className="mb-8 space-y-3 border-b border-border/70 pb-7 sm:mb-10 sm:pb-8">
        <h1 className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">{title}</h1>
        <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">{lead}</p>
      </header>
      <div className="space-y-8 text-[0.9375rem] leading-[1.7] text-foreground/90 [&_a]:text-primary [&_a]:underline [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:tracking-[-0.01em] [&_h2]:text-foreground [&_li]:pl-1 [&_p+p]:mt-3 [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
        {children}
      </div>
    </article>
  );
}
