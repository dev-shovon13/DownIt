#!/usr/bin/env node
/**
 * Downloads static Linux builds of yt-dlp and FFmpeg into ./bin, so they ship
 * inside the Vercel functions (next.config.ts traces ./bin). Runs before
 * `next build`, and only does anything on a Linux Vercel build, or anywhere
 * with DOWNIT_FETCH_BINARIES=1. Self-hosted installs use yt-dlp and FFmpeg
 * from PATH instead.
 *
 * yt-dlp: the latest release, checked against the release's SHA2-256SUMS.
 *         YouTube changes often, so an old yt-dlp soon stops working.
 * FFmpeg: a pinned static build from the ffmpeg-static project.
 */
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

const wanted = process.env.DOWNIT_FETCH_BINARIES === "1" || process.env.VERCEL === "1";
if (!wanted) process.exit(0);
if (process.platform !== "linux" || process.arch !== "x64") {
  console.error(`[binaries] static builds are for linux-x64, not ${process.platform}-${process.arch}`);
  process.exit(1);
}

const BIN = path.resolve("bin");
const YTDLP_BASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
const FFMPEG_URL = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-x64.gz";

async function download(url, target, { gunzip = false } = {}) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  const part = `${target}.part`;
  const steps = [Readable.fromWeb(res.body)];
  if (gunzip) steps.push(createGunzip());
  await pipeline(...steps, createWriteStream(part));
  await rename(part, target);
  await chmod(target, 0o755);
  return (await stat(target)).size;
}

async function sha256(file) {
  return createHash("sha256").update(await readFile(file)).digest("hex");
}

async function main() {
  await mkdir(BIN, { recursive: true });

  const ytdlp = path.join(BIN, "yt-dlp");
  const size = await download(`${YTDLP_BASE}/yt-dlp_linux`, ytdlp);
  const sums = await (await fetch(`${YTDLP_BASE}/SHA2-256SUMS`, { redirect: "follow" })).text();
  const expected = sums.split("\n").find((line) => line.trim().endsWith(" yt-dlp_linux"))?.split(/\s+/)[0];
  const actual = await sha256(ytdlp);
  if (!expected || expected !== actual) {
    await rm(ytdlp, { force: true });
    throw new Error(`yt-dlp checksum mismatch (expected ${expected ?? "none"}, got ${actual})`);
  }
  console.info(`[binaries] yt-dlp: ${(size / 1e6).toFixed(1)} MB, checksum ok`);

  const ffmpegSize = await download(FFMPEG_URL, path.join(BIN, "ffmpeg"), { gunzip: true });
  console.info(`[binaries] ffmpeg: ${(ffmpegSize / 1e6).toFixed(1)} MB`);
}

main().catch((error) => {
  console.error(`[binaries] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
