import type { Readable } from "node:stream";
import type { CaptionFormat, DownloadKind, MediaInfo, Platform } from "@/types/media";
import type { MediaRef } from "@/lib/validators/url";
import type { ServerConfig } from "@/lib/config";
import type { MediaProcessor } from "@/lib/media/processor";
import type { FileStorage } from "@/lib/storage";

export interface PlatformContext {
  config: ServerConfig;
  /** Path to a working FFmpeg binary, or null when unavailable. */
  ffmpeg: string | null;
  processor: MediaProcessor | null;
}

export interface ProduceContext extends PlatformContext {
  storage: FileStorage;
}

export interface ProduceRequest {
  media: MediaInfo;
  kind: DownloadKind;
  optionId: string;
  captionFormat: CaptionFormat | null;
}

/** What an adapter hands back to the job runner. */
export type Artifact =
  | { type: "stream"; stream: Readable; mime: string }
  | { type: "buffer"; data: Buffer; mime: string }
  /** A scratch file created through `storage.scratchPath`. */
  | { type: "file"; path: string; mime: string };

/**
 * One integration per platform, isolated behind this interface. Adapters only
 * use official or explicitly authorized interfaces.
 */
export interface PlatformAdapter {
  readonly platform: Platform;
  analyze(ref: MediaRef, ctx: PlatformContext): Promise<MediaInfo>;
  produce(req: ProduceRequest, ctx: ProduceContext): Promise<Artifact>;
}
