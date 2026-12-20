/**
 * Starts a browser download of a same-origin file URL. The server answers with
 * Content-Disposition: attachment, so the page stays where it is.
 */
export function saveFile(url: string, fileName?: string | null): void {
  const a = document.createElement("a");
  a.href = url;
  if (fileName) a.download = fileName;
  a.rel = "noopener";
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
