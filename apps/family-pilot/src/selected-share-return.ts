export function selectedShareReturn<Draft>(refresh: (draft: Draft) => void, authorityExpired?: (draft: Draft) => boolean) {
  let pending: { draft: Draft; expiresAt: number } | undefined;

  function clear() {
    if (!pending) return;
    pending = undefined;
    window.removeEventListener?.("focus", onReturn);
    document.removeEventListener?.("visibilitychange", onReturn);
  }

  function onReturn() {
    const candidate = pending;
    if (!candidate || document.hidden ||
        (Date.now() <= candidate.expiresAt && !authorityExpired?.(candidate.draft)) || pending !== candidate) return;
    clear();
    refresh(candidate.draft);
  }

  return {
    track(draft: Draft, expiresAt: number) {
      if (!pending) {
        window.addEventListener?.("focus", onReturn);
        document.addEventListener?.("visibilitychange", onReturn);
      }
      pending = { draft, expiresAt };
    },
    clear,
  };
}
