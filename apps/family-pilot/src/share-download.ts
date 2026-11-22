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
