import { Downloader } from "@/components/downloader/downloader";

export default function HomePage() {
  return (
    <div className="relative isolate">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[30rem] bg-[radial-gradient(60rem_24rem_at_50%_-4rem,var(--glow),transparent_70%)]"
      />
      <div className="mx-auto w-full max-w-5xl px-4 pt-7 pb-12 sm:px-6 sm:pt-16 sm:pb-20 lg:pt-20">
        <Downloader>
          <div className="mb-7 space-y-3 sm:mb-9 sm:text-center">
            <h1 className="text-[2.125rem] leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-5xl">
              Your media. <span className="text-primary">Your way.</span>
            </h1>
            <p className="max-w-xl text-[0.9375rem] leading-relaxed text-muted-foreground sm:mx-auto sm:text-lg">
              Download videos, audio, and captions from supported platforms in one simple place.
            </p>
          </div>
        </Downloader>
      </div>
    </div>
  );
}
