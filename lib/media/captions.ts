/** Caption format detection and SRT ⇄ WebVTT conversion. */
import type { CaptionFormat } from "@/types/media";

export function detectCaptionFormat(text: string): CaptionFormat | null {
  const head = text.replace(/^\uFEFF/, "").trimStart();
  if (head.startsWith("WEBVTT")) return "vtt";
  if (/^\d+\s*\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(head)) return "srt";
  return null;
}

export function srtToVtt(srt: string): string {
  const body = srt
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
    .trim();
  return `WEBVTT\n\n${body}\n`;
}

export function vttToSrt(vtt: string): string {
  const lines = vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const cues: string[][] = [];
  let current: string[] | null = null;
  let inHeaderBlock = true;
  let skipBlock = false;

  for (const line of lines) {
    if (inHeaderBlock) {
      if (line.trim() === "") inHeaderBlock = false;
      continue;
    }
    // Only a truly empty line ends a WebVTT block; a line of spaces is (blank) cue text.
    if (line === "") {
      if (current && current.length) cues.push(current);
      current = null;
      skipBlock = false;
      continue;
    }
    if (skipBlock) continue;
    if (!current && /^(NOTE|STYLE|REGION)\b/.test(line)) {
      skipBlock = true;
      continue;
    }
    if (line.includes("-->")) {
      const timing = line
        .replace(/(^|\s)(\d{2}:\d{2})\.(\d{3})/g, "$100:$2,$3") // mm:ss.mmm → 00:mm:ss,mmm
        .replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, "$1,$2")
        .replace(/\s+(align|line|position|size|vertical|region):\S+/g, "")
        .trim();
      current = [timing];
      continue;
    }
    // Whitespace-only lines are text in WebVTT but end a cue in SRT: drop them.
    if (current) {
      const text = line.replace(/<[^>]+>/g, "");
      if (text.trim()) current.push(text);
    }
    // Lines before a timing line are cue identifiers: dropped (SRT numbers cues itself).
  }
  if (current && current.length) cues.push(current);

  return (
    cues
      .filter((c) => c[0]?.includes("-->") && c.length > 1)
      .map((c, i) => `${i + 1}\n${c.join("\n")}`)
      .join("\n\n") + "\n"
  );
}

/** Converts caption text to the requested format; throws on unrecognized input. */
export function convertCaptions(text: string, target: CaptionFormat): string {
  const source = detectCaptionFormat(text);
  if (!source) throw new Error("Unrecognized caption format");
  if (source === target) return text.replace(/^\uFEFF/, "");
  return target === "vtt" ? srtToVtt(text) : vttToSrt(text);
}
