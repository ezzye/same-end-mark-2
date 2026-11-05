import type {ClipAudioAssetCard} from './clip-audio-asset-contract';

type Context = {
  cards: () => readonly ClipAudioAssetCard[];
  current: () => boolean;
  usable: (id: string) => boolean;
  download: (id: string, signal: AbortSignal) => Promise<Uint8Array>;
  audio: HTMLAudioElement;
  acquire: (id: string) => void;
  release: () => void;
  beforeClear?: () => void;
  changed: () => void;
  status: (text: string) => void;
  now?: () => number;
};

/** One manually selected sound clip; data retrieval and permission to play remain separate. */
export function createClipAudioPlayer(ctx: Context) {
  const now = ctx.now ?? Date.now;
  const audio = ctx.audio;
  let epoch = 0, owned = false, reconnecting = false, paused = false, blocked = false, pending: string | undefined, waiting: string | undefined;
  let active: {id: string; abort: AbortController; timer: ReturnType<typeof setTimeout>} | undefined;
  let selected: {card: ClipAudioAssetCard; url: string; timer: ReturnType<typeof setTimeout>; handlers: [string, EventListener][]} | undefined;
  let playAttempt = 0;
  const cardFor = (id: string) => ctx.cards().find(c => c.clipId === id && c.expiresAtMs > now());
  const notify = () => ctx.changed();
  const take = (id: string) => { owned = true; ctx.acquire(id); };
  const release = () => { if (owned) { owned = false; ctx.release(); } };

  function clearPlayer() {
    playAttempt++;
    const old = selected; selected = undefined;
    if (!old) return;
    ctx.beforeClear?.(); clearTimeout(old.timer);
    for (const [name, fn] of old.handlers) audio.removeEventListener(name, fn);
    try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch { /* Finish releasing the URL. */ }
    URL.revokeObjectURL(old.url);
  }
  function stop(text = '') {
    epoch++; reconnecting = false; pending = undefined; waiting = undefined; active?.abort.abort(); if (active) clearTimeout(active.timer); clearPlayer();
    paused = blocked = false; release();
    if (text) ctx.status(text);
    notify();
  }
  function resume() {
    const current = selected;
    if (!current) { if (owned && (pending || active)) { paused = blocked = false; pump(); notify(); } return; }
    if (!cardFor(current.card.clipId)) return;
    take(current.card.clipId); paused = blocked = false;
    const attempt = ++playAttempt;
    // Called directly from the ready button before any asynchronous work.
    let playing: Promise<void>;
    try { playing = audio.play(); }
    catch { paused = blocked = true; ctx.status('Sound is ready. Press Play this audio to listen.'); notify(); return; }
    void Promise.resolve(playing).then(() => {
      if (selected === current && attempt === playAttempt) { ctx.status('Playing shared audio.'); notify(); }
    }, () => {
      if (selected === current && attempt === playAttempt) { paused = blocked = true; ctx.status('Sound is ready. Press Play this audio to listen.'); notify(); }
    });
    notify();
  }
  function pump() {
    if (active || paused || reconnecting || !pending || !ctx.current()) return;
    const id = pending;
    const card = cardFor(id);
    if (!card) { pending = undefined; release(); ctx.status('This audio clip is no longer available.'); notify(); return; }
    if (!ctx.usable(id)) {
      if (waiting !== id) { waiting = id; ctx.status('Waiting for a participant with this sound clip.'); notify(); }
      return;
    }
    waiting = undefined; pending = undefined;
    const stamp = epoch, abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), Math.max(1, Math.min(300_000, card.expiresAtMs - now())));
    active = {id, abort, timer};
    ctx.status('Getting the selected sound clip from a participant…'); notify();
    const valid = () => stamp === epoch && !abort.signal.aborted && ctx.current() && cardFor(id)?.signature === card.signature;
    void (async () => {
      try {
        const bytes = await ctx.download(id, abort.signal);
        if (!valid()) { if (stamp === epoch) ctx.status('This audio clip is no longer available.'); return; }
        if (bytes.byteLength !== card.audioDescriptor.lengthBytes) throw Error('Audio size changed.');
        clearPlayer();
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], {type: 'audio/mp4'}));
        if (!valid()) { URL.revokeObjectURL(url); return; }
        const handlers: [string, EventListener][] = [];
        const on = (name: string, fn: EventListener) => { handlers.push([name, fn]); audio.addEventListener(name, fn); };
        const current = () => selected?.url === url && stamp === epoch;
        on('play', () => { if (current()) { take(id); paused = blocked = false; ctx.status('Playing shared audio.'); notify(); } });
        on('pause', () => { if (current() && !audio.ended) { playAttempt++; paused = true; ctx.status('Audio paused. Press Play this audio to continue.'); notify(); } });
        on('ended', () => { if (current()) { clearPlayer(); paused = blocked = false; ctx.status('Audio clip finished.'); release(); notify(); } });
        on('error', () => { if (current()) { stop('This audio clip could not play. Choose another clip.'); } });
        const expiry = setTimeout(() => { if (current()) stop('Audio clip expired.'); }, Math.max(1, card.expiresAtMs - now()));
        selected = {card, url, timer: expiry, handlers}; audio.src = url;
        if (!paused) resume(); else { ctx.status('Sound is ready. Press Play this audio to listen.'); notify(); }
      } catch {
        if (stamp === epoch) { ctx.status('The sound clip could not be retrieved. Try again when a participant has it.'); release(); }
      } finally {
        if (active?.abort === abort) { clearTimeout(timer); active = undefined; }
        if (pending) pump();
        else if (!selected && !active) release();
        notify();
      }
    })();
  }
  return {
    select(id: string) {
      if (!ctx.current() || !cardFor(id)) return;
      epoch++; active?.abort.abort(); clearPlayer(); paused = blocked = false;
      pending = id; waiting = undefined; take(id); pump(); notify();
    },
    pause() { if (!owned) return; paused = true; playAttempt++; if (selected) audio.pause(); ctx.status('Audio paused.'); notify(); },
    resume,
    stop,
    suspend() {
      reconnecting = true;
      if (!selected && (pending || active)) { const id = pending ?? active!.id; epoch++; active?.abort.abort(); if (active) clearTimeout(active.timer); pending = id; ctx.status('Reconnecting to continue your selected sound clip…'); }
      notify();
    },
    reattach() { reconnecting = false; this.observe(); },
    observe() {
      if (reconnecting) return;
      if (selected && cardFor(selected.card.clipId)?.signature !== selected.card.signature) stop('This audio clip is no longer available.');
      if (active && !cardFor(active.id)) active.abort.abort();
      if (pending && ctx.current()) pump();
    },
    get selection() { const id = selected?.card.clipId ?? pending ?? active?.id; return owned && id ? {clipId: id} : undefined; },
    get busy() { return !!active || !!pending; },
    get canResume() { return (!!selected && (paused || blocked)) || (owned && paused && !!(pending || active)); },
    get ownsPlayback() { return owned; },
  };
}
