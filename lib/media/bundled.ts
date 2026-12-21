/**
 * Binaries shipped inside the deployment, in ./bin. On Vercel there is no
 * package manager at runtime, so scripts/fetch-binaries.mjs downloads static
 * Linux builds of yt-dlp and FFmpeg during the build, and next.config.ts
 * traces ./bin into the API functions. Self-hosted installs normally have
 * neither file and use the tools on PATH instead.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function bundledBinary(name: "yt-dlp" | "ffmpeg"): string | null {
  const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "bin", name);
  if (!fs.existsSync(file)) return null;
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return file;
  } catch {
    // Deployed files can lose their executable bit, and the deployment is read-only: run a copy from /tmp.
  }
  const copy = path.join(/*turbopackIgnore: true*/ os.tmpdir(), "downit-bin", name);
  try {
    if (!fs.existsSync(copy)) {
      fs.mkdirSync(path.dirname(copy), { recursive: true });
      fs.copyFileSync(file, copy);
    }
    fs.chmodSync(copy, 0o755);
    return copy;
  } catch {
    return null;
  }
}
