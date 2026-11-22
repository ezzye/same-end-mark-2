/** Starts a browser download of a prepared file. True when the browser accepted the request. */
export function startShareDownload(file: File, filename = file.name): boolean {
  let url: string | undefined;
  try {
    url = URL.createObjectURL(file);
    const downloadUrl = url;
    const anchor = document.createElement("a");
    anchor.href = downloadUrl;
    anchor.download = filename;
    anchor.click();
    const timer = setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return true;
  } catch {
    if (url) URL.revokeObjectURL(url);
    return false;
  }
}

/** Opens a site in a new tab, or hands a messaging or mail address to the device. */
export function openShareLink(href: string): void {
  if (/^https?:/u.test(href)) window.open(href, "_blank", "noopener,noreferrer");
  else window.location.assign(href);
}
