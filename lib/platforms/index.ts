import type { Platform } from "@/types/media";
import { getConfig } from "@/lib/config";
import { findFfmpeg } from "@/lib/media/ffmpeg";
import { resolveMediaProcessor } from "@/lib/media/processor";
import { youtubeAdapter } from "./youtube";
import { facebookAdapter } from "./facebook";
import type { PlatformAdapter, PlatformContext } from "./types";

const adapters: Record<Platform, PlatformAdapter> = {
  youtube: youtubeAdapter,
  facebook: facebookAdapter,
};

let overrides: Partial<Record<Platform, PlatformAdapter>> = {};

export function getAdapter(platform: Platform): PlatformAdapter {
  return overrides[platform] ?? adapters[platform];
}

export function setAdapterForTests(platform: Platform, adapter: PlatformAdapter | null): void {
  if (adapter) overrides[platform] = adapter;
  else {
    overrides = { ...overrides };
    delete overrides[platform];
  }
}

export async function getPlatformContext(): Promise<PlatformContext> {
  const ffmpeg = await findFfmpeg();
  return { config: getConfig(), ffmpeg, processor: await resolveMediaProcessor(ffmpeg) };
}

export type { PlatformAdapter, PlatformContext } from "./types";
