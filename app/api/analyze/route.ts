import { analyzeRequestSchema } from "@/lib/validators/api";
import { errorResponse, json, readJson } from "@/lib/api/respond";
import { analyzeUrl } from "@/lib/media/analyze";
import { getConfig } from "@/lib/config";
import { assertSameOrigin, clientKey, enforceRateLimit, ensureOwner } from "@/lib/security/request";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ownerId = await ensureOwner();
    enforceRateLimit("analyze", getConfig().rateLimitAnalyzePerMinute, clientKey(request, ownerId));
    const { url } = analyzeRequestSchema.parse(await readJson(request));
    const result = await analyzeUrl(url, ownerId);
    return json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
