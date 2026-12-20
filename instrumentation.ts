/**
 * Embedded worker: on by default in development, opt-in in production
 * (DOWNIT_EMBEDDED_WORKER=1) for single-process hosting. Production setups
 * should prefer the separate `npm run worker` process (see README).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { shouldEmbedWorker } = await import("./lib/jobs/embedded");
  if (!shouldEmbedWorker()) return;
  const g = globalThis as unknown as { __downitWorker?: boolean };
  if (g.__downitWorker) return;
  g.__downitWorker = true;
  const { startWorker } = await import("./lib/jobs/runner");
  startWorker();
}
