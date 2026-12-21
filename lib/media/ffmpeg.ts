/**
 * Optional FFmpeg integration: audio conversion and merging YouTube streams. Arguments are passed as
 * an array (no shell), paths are server-generated scratch files only.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { getConfig } from "@/lib/config";
import { AppError } from "@/lib/errors/app-error";
import { bundledBinary } from "./bundled";

let detected: { at: number; value: Promise<string | null> } | null = null;
const RETRY_MISSING_MS = 60_000;

function probe(bin: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(bin, ["-version"], { stdio: "ignore", windowsHide: true });
      const timer = setTimeout(() => {
        child.kill();
        resolve(false);
      }, 5000);
      child.on("error", () => {
        clearTimeout(timer);
        resolve(false);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
    } catch {
      resolve(false);
    }
  });
}

/** Places to look when FFMPEG_PATH is unset. */
function candidates(): string[] {
  const bundled = bundledBinary("ffmpeg");
  const list = bundled ? [bundled, "ffmpeg"] : ["ffmpeg"];
  // winget changes PATH only for processes started after the install, so a running
  // server also looks where winget puts the binary: a Links shortcut, or (when it
  // can't create one) the package's own bin folder.
  const local = process.env.LOCALAPPDATA;
  if (process.platform === "win32" && local) {
    const winget = path.join(/*turbopackIgnore: true*/ local, "Microsoft", "WinGet");
    list.push(path.join(/*turbopackIgnore: true*/ winget, "Links", "ffmpeg.exe"));
    list.push(...wingetPackageBinaries(path.join(/*turbopackIgnore: true*/ winget, "Packages")));
  }
  return list;
}

/** ffmpeg.exe inside winget's FFmpeg packages (Gyan.FFmpeg*, BtbN.FFmpeg*), newest build first. */
export function wingetPackageBinaries(packagesDir: string): string[] {
  const found: string[] = [];
  try {
    for (const pkg of readdirSync(packagesDir)) {
      if (!/^(Gyan|BtbN)\.FFmpeg/i.test(pkg)) continue;
      const pkgDir = path.join(/*turbopackIgnore: true*/ packagesDir, pkg);
      for (const build of readdirSync(pkgDir).sort().reverse()) {
        const bin = path.join(/*turbopackIgnore: true*/ pkgDir, build, "bin", "ffmpeg.exe");
        if (existsSync(bin)) found.push(bin);
      }
    }
  } catch {
    // No winget packages folder: nothing to add.
  }
  return found;
}

/**
 * Resolves the FFmpeg binary (FFMPEG_PATH, else the one bundled in ./bin,
 * else "ffmpeg" on PATH, else the winget location on Windows), or null. A miss is re-checked after a minute,
 * so installing FFmpeg doesn't require a restart.
 */
export function findFfmpeg(): Promise<string | null> {
  if (detected && Date.now() - detected.at <= RETRY_MISSING_MS) return detected.value;
  if (detected) {
    const previous = detected.value;
    return previous.then((found) => found ?? refresh());
  }
  return refresh();
}

function refresh(): Promise<string | null> {
  const configured = getConfig().ffmpegPath;
  const value = (async () => {
    for (const bin of configured ? [configured] : candidates()) {
      if (await probe(bin)) return bin;
    }
    return null;
  })();
  detected = { at: Date.now(), value };
  return value;
}

export function resetFfmpegDetection(): void {
  detected = null;
}

export function audioArgs(input: string, output: string, container: "mp3" | "m4a", bitrateKbps: number): string[] {
  const codec = container === "mp3" ? ["-c:a", "libmp3lame"] : ["-c:a", "aac", "-movflags", "+faststart"];
  return [
    "-hide_banner",
    "-loglevel", "error",
    "-nostdin",
    "-y",
    "-i", input,
    "-vn", "-sn", "-dn",
    ...codec,
    "-b:a", `${bitrateKbps}k`,
    output,
  ];
}

export function runFfmpeg(bin: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 4000) stderr += d.toString();
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new AppError("PROCESSING_FAILED", "Audio conversion could not start.", { cause: err }));
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else
        reject(
          new AppError("PROCESSING_FAILED", "Audio conversion failed.", {
            cause: new Error(`ffmpeg exited ${code}: ${stderr.slice(0, 500)}`),
          }),
        );
    });
  });
}
