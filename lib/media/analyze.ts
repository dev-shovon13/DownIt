import type { AnalysisResult } from "@/types/media";
import { parseMediaUrl } from "@/lib/validators/url";
import { AppError } from "@/lib/errors/app-error";
import { BlockedRequestError } from "@/lib/security/safe-fetch";
import { getAdapter, getPlatformContext } from "@/lib/platforms";
import { saveAnalysis } from "@/lib/jobs/repository";

/** Validates a URL, fetches real metadata through its platform adapter and stores the analysis. */
export async function analyzeUrl(rawUrl: string, ownerId: string): Promise<AnalysisResult> {
  const check = parseMediaUrl(rawUrl);
  if (!check.ok) {
    const code = check.code === "EMPTY" ? "INVALID_URL" : check.code;
    throw new AppError(code, check.message);
  }
  const ctx = await getPlatformContext();
  let media;
  try {
    media = await getAdapter(check.ref.platform).analyze(check.ref, ctx);
  } catch (error) {
    if (error instanceof BlockedRequestError) {
      throw new AppError("PROVIDER_ERROR", "The platform redirected somewhere DownIt won't follow.", { cause: error });
    }
    if (error instanceof Error && "code" in error && typeof error.code === "string" && /^E[A-Z]+/.test(error.code)) {
      // DNS / socket errors (ENOTFOUND, ECONNRESET, …)
      throw new AppError("PROVIDER_ERROR", "The platform couldn't be reached.", { cause: error });
    }
    throw error;
  }
  const analysisId = await saveAnalysis(ownerId, media, ctx.config.analysisTtlMinutes);
  return { analysisId, media };
}
