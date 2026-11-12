/** Best effort within the current trusted gesture; never disturb loaded media. */
export function primeProgrammeElements(elements: readonly HTMLMediaElement[]): void {
  for (const element of elements) {
    if (!element.paused || element.getAttribute('src') !== null || element.currentSrc || element.srcObject || element.querySelector('source')) continue;
    try {
      const playing = element.play();
      void Promise.resolve(playing).catch(() => {});
      element.pause();
    } catch {
      // A browser may reject an empty or unsupported element synchronously.
    }
  }
}
