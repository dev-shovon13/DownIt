import { isServerless } from "@/lib/runtime";

/**
 * Whether the Next.js server should run the job worker in-process.
 * DOWNIT_EMBEDDED_WORKER=1 forces it on and =0 forces it off. When it is unset,
 * it is on in development, so `npm run dev` processes downloads by itself, and
 * off in production, where the separate `npm run worker` process is preferred.
 */
export function shouldEmbedWorker(env: Record<string, string | undefined> = process.env): boolean {
  // Serverless functions stop between requests; jobs run through lib/jobs/dispatch.ts instead.
  if (isServerless(env)) return false;
  const flag = env.DOWNIT_EMBEDDED_WORKER?.trim();
  if (flag === "1") return true;
  if (flag === "0") return false;
  return env.NODE_ENV !== "production";
}
