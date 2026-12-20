// Stand-in for the yt-dlp CLI in tests: no network. Behaviour is driven by FAKE_YTDLP_MODE.
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const mode = process.env.FAKE_YTDLP_MODE ?? "ok";
if (process.env.FAKE_YTDLP_LOG) fs.appendFileSync(process.env.FAKE_YTDLP_LOG, JSON.stringify(args) + "\n");

const value = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes("--version")) {
  process.stdout.write("2025.12.08\n");
  process.exit(0);
}
if (mode === "private") {
  process.stderr.write("ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video\n");
  process.exit(1);
}
if (mode === "bot") {
  process.stderr.write("ERROR: [youtube] abc: Sign in to confirm you're not a bot.\n");
  process.exit(1);
}
if (args.includes("--dump-single-json")) {
  process.stdout.write(fs.readFileSync(process.env.FAKE_YTDLP_INFO, "utf8"));
  process.exit(0);
}
const out = value("-o");
if (args.includes("--write-subs") || args.includes("--write-auto-subs")) {
  const lang = value("--sub-langs");
  const file = out.replace("%(ext)s", `${lang}.vtt`);
  fs.writeFileSync(file, "WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello there\n");
  process.exit(0);
}
if (mode === "too-large") {
  process.stdout.write("[download] File is larger than max-filesize (999 bytes > 10 bytes). Aborting.\n");
  process.exit(0);
}
if (mode === "renamed") {
  // Final file lands with another extension, alongside a leftover per-format fragment.
  const stem = out.replace(/\.[^.\\/]+$/, "");
  fs.writeFileSync(`${stem}.f137.mp4`, "fragment");
  fs.writeFileSync(`${stem}.mkv`, "merged-media");
  process.exit(0);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `media:${value("-f")}`);
process.exit(0);
