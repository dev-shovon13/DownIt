/**
 * Standalone worker process: `npm run worker`.
 * Claims queued jobs from the shared SQLite store, produces files into
 * temporary storage, and runs expiry/retention cleanup.
 */
import { startWorker } from "@/lib/jobs/runner";
import { getConfig } from "@/lib/config";
import { findFfmpeg } from "@/lib/media/ffmpeg";

async function main() {
  const config = getConfig();
  const ffmpeg = await findFfmpeg();
  console.info(`[worker] data dir: ${config.dataDir}`);
  console.info(`[worker] ffmpeg: ${ffmpeg ? "available" : "not found (audio extraction disabled)"}`);
  console.info(
    `[worker] providers: youtube-api=${config.youtubeApiKey ? "on" : "off"} youtube-oauth=${
      config.youtubeOAuthAccessToken ? "on" : "off"
    } facebook=${config.facebookAccessToken ? "on" : "off"} processor=${config.mediaProcessorUrl ? "on" : "off"}`,
  );
  const worker = startWorker();
  const shutdown = async (signal: string) => {
    console.info(`[worker] ${signal} received, finishing in-flight jobs…`);
    await worker.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void main();
