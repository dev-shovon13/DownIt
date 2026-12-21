import type { NextRequest } from "next/server";
import { jobIdSchema } from "@/lib/validators/api";
import { errorResponse, json } from "@/lib/api/respond";
import { AppError } from "@/lib/errors/app-error";
import { getJob, requeueJob, toPublicJob } from "@/lib/jobs/repository";
import { removeDownload } from "@/lib/jobs/service";
import { dispatchJob, dispatchUpkeep } from "@/lib/jobs/dispatch";
import { assertSameOrigin, readOwner } from "@/lib/security/request";

/** On Vercel, retried and rescued jobs run in this function after the response (see lib/jobs/dispatch.ts). */
export const maxDuration = 300;

async function ownerAndId(ctx: RouteContext<"/api/downloads/[id]">) {
  const { id } = await ctx.params;
  const parsed = jobIdSchema.safeParse(id);
  const ownerId = await readOwner();
  if (!parsed.success || !ownerId) throw new AppError("JOB_NOT_FOUND", "That download doesn't exist.");
  return { ownerId, id: parsed.data };
}

/** Current status of one job (polled by the UI while it's queued/processing). */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/downloads/[id]">) {
  try {
    const { ownerId, id } = await ownerAndId(ctx);
    const row = await getJob(ownerId, id);
    if (!row) throw new AppError("JOB_NOT_FOUND", "That download doesn't exist.");
    if (row.status === "queued" || row.status === "processing") dispatchUpkeep();
    return json({ job: toPublicJob(row) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Retries a failed job. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/downloads/[id]">) {
  try {
    assertSameOrigin(request);
    const { ownerId, id } = await ownerAndId(ctx);
    const row = await getJob(ownerId, id);
    if (!row) throw new AppError("JOB_NOT_FOUND", "That download doesn't exist.");
    if (row.status !== "failed") throw new AppError("BAD_REQUEST", "Only failed downloads can be retried.");
    const updated = await requeueJob(ownerId, id);
    if (updated?.status === "queued") dispatchJob(id);
    return json({ job: toPublicJob(updated ?? row) }, 202);
  } catch (error) {
    return errorResponse(error);
  }
}

/** Removes one history item and deletes its file. */
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/downloads/[id]">) {
  try {
    assertSameOrigin(request);
    const { ownerId, id } = await ownerAndId(ctx);
    const removed = await removeDownload(ownerId, id);
    if (!removed) throw new AppError("JOB_NOT_FOUND", "That download doesn't exist.");
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
