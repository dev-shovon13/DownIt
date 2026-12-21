import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { jobIdSchema } from "@/lib/validators/api";
import { errorResponse } from "@/lib/api/respond";
import { AppError } from "@/lib/errors/app-error";
import { getJob } from "@/lib/jobs/repository";
import { effectiveStatus } from "@/lib/jobs/status";
import { getStorage } from "@/lib/storage";
import { verifyFileToken } from "@/lib/security/signing";
import { readOwner } from "@/lib/security/request";
import { contentDisposition } from "@/lib/utils/filename";
import { isAllowedMime } from "@/lib/media/formats";

/**
 * Secure file delivery. Requires all of: the owning browser's cookie, a valid
 * signed token bound to this job and its expiry, and a job that is still
 * ready. Files are looked up by server-generated key, never by path.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/files/[id]">) {
  try {
    const { id } = await ctx.params;
    const token = request.nextUrl.searchParams.get("t") ?? "";
    const parsed = jobIdSchema.safeParse(id);
    const ownerId = await readOwner();
    if (!parsed.success || !ownerId) throw new AppError("JOB_NOT_FOUND", "That file doesn't exist.");

    const job = await getJob(ownerId, parsed.data);
    if (!job) throw new AppError("JOB_NOT_FOUND", "That file doesn't exist.");
    if (effectiveStatus(job.status, job.expires_at) === "expired") {
      throw new AppError("EXPIRED", "This file has expired.");
    }
    if (job.status !== "ready" || !job.file_key || !job.file_name || !job.mime) {
      throw new AppError("JOB_NOT_FOUND", "That file isn't ready.");
    }
    if (!verifyFileToken(job.id, token)) throw new AppError("FORBIDDEN", "This download link is invalid.");
    if (!isAllowedMime(job.kind, job.mime)) throw new AppError("FORBIDDEN", "This file can't be served.");

    const storage = getStorage();
    // Remote stores (Vercel Blob) serve the file themselves, so redirect once the checks pass.
    const direct = storage.directDownloadUrl?.(job.file_key);
    if (direct) {
      return new Response(null, {
        status: 302,
        headers: { location: direct, "cache-control": "private, no-store", "referrer-policy": "no-referrer" },
      });
    }

    const file = await storage.open(job.file_key);
    if (!file) throw new AppError("EXPIRED", "This file is no longer available.");

    return new Response(Readable.toWeb(file.stream as Readable) as ReadableStream, {
      status: 200,
      headers: {
        "content-type": job.mime,
        "content-length": String(file.sizeBytes),
        "content-disposition": contentDisposition(job.file_name),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "referrer-policy": "no-referrer",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
