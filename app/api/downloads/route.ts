import { createDownloadSchema } from "@/lib/validators/api";
import { errorResponse, json, readJson } from "@/lib/api/respond";
import { getConfig } from "@/lib/config";
import { listJobs, toPublicJob } from "@/lib/jobs/repository";
import { clearHistory, createDownload } from "@/lib/jobs/service";
import { dispatchJob, dispatchUpkeep } from "@/lib/jobs/dispatch";
import { assertSameOrigin, clientKey, enforceRateLimit, ensureOwner, readOwner } from "@/lib/security/request";

/** On Vercel, a new job runs in this function after the response (see lib/jobs/dispatch.ts). */
export const maxDuration = 300;

/** This browser's download history. */
export async function GET() {
  try {
    const ownerId = await readOwner();
    if (!ownerId) return json({ jobs: [] });
    const now = Date.now();
    const rows = await listJobs(ownerId);
    if (rows.some((row) => row.status === "queued" || row.status === "processing")) dispatchUpkeep();
    return json({ jobs: rows.map((row) => toPublicJob(row, now)) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Creates a download job for an option offered by a stored analysis. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ownerId = await ensureOwner();
    enforceRateLimit("downloads", getConfig().rateLimitDownloadsPerMinute, clientKey(request, ownerId));
    const body = createDownloadSchema.parse(await readJson(request));
    const { job, created } = await createDownload({
      ownerId,
      analysisId: body.analysisId,
      kind: body.kind,
      optionId: body.optionId,
      captionFormat: body.captionFormat ?? null,
    });
    if (created) dispatchJob(job.id);
    return json({ job: toPublicJob(job) }, created ? 202 : 200);
  } catch (error) {
    return errorResponse(error);
  }
}

/** Clears this browser's history and deletes its files. */
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const ownerId = await readOwner();
    if (ownerId) await clearHistory(ownerId);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
