import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { wingetPackageBinaries } from "@/lib/media/ffmpeg";

let root: string | null = null;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = null;
});

function makeBin(...parts: string[]) {
  const dir = path.join(root!, ...parts, "bin");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "ffmpeg.exe"), "");
  return path.join(dir, "ffmpeg.exe");
}

describe("wingetPackageBinaries", () => {
  it("finds FFmpeg in winget package folders, newest build first", () => {
    root = mkdtempSync(path.join(os.tmpdir(), "downit-winget-"));
    const older = makeBin("Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe", "ffmpeg-8.0-full_build");
    const newer = makeBin("Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe", "ffmpeg-9.1-full_build");
    const btbn = makeBin("BtbN.FFmpeg.GPL_Microsoft.Winget.Source_8wekyb3d8bbwe", "ffmpeg-master-win64-gpl");
    makeBin("Some.Other.Tool_x", "build"); // not an FFmpeg package: ignored
    mkdirSync(path.join(root, "Gyan.FFmpeg_y", "no-bin-here"), { recursive: true });

    const found = wingetPackageBinaries(root);
    expect(found).toHaveLength(3);
    expect(found).toContain(btbn);
    expect(found.indexOf(newer)).toBeLessThan(found.indexOf(older));
  });

  it("returns nothing when the packages folder doesn't exist", () => {
    expect(wingetPackageBinaries(path.join(os.tmpdir(), "downit-no-such-dir-xyz"))).toEqual([]);
  });
});
