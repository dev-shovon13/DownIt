const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/**
 * Turns an arbitrary title into a safe download filename: no path
 * separators, control characters or reserved names, bounded length.
 */
export function sanitizeFilename(title: string, extension: string, maxLength = 120): string {
  const ext = extension.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 8) || "bin";
  let base = title
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (!base || WINDOWS_RESERVED.test(base)) base = "download";
  const budget = maxLength - ext.length - 1;
  if (base.length > budget) base = base.slice(0, budget).trim();
  return `${base}.${ext}`;
}

/** RFC 6266 Content-Disposition value with an ASCII fallback. */
export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
