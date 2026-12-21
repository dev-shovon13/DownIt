/**
 * Where the app is running. On a serverless platform (Vercel) there is no
 * long-lived process: no background worker, no persistent disk, only /tmp.
 * Jobs then run right after the request that created them (see
 * lib/jobs/dispatch.ts), and data lives in Postgres and Blob storage.
 */
export function isServerless(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL === "1" || Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
}
