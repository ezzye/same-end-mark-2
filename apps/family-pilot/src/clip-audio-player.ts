import {createMediaPositionLifecycle} from './media-position-lifecycle';
import type {AdaptiveDeliveryPolicy} from './adaptive-delivery';
import type {ClipAudioAssetCard} from './clip-audio-asset-contract';

type Context = {
  waitForPosition?:()=>Promise<unknown>|undefined;
  downloadVerifiedLocal?: (id:string,signal:AbortSignal)=>Promise<Uint8Array>;
  hasVerifiedLocal?: (id:string)=>boolean;
  viewingPosition?:(post:string,asset:string,duration:number,expires:number,time?:number|null)=>number|undefined;
  clickOnly?: boolean;
  localPlaybackCurrent?:()=>boolean;
  canContinueLocal?:()=>boolean;
  cards: () => readonly ClipAudioAssetCard[];
  current: () => boolean;
  usable: (id: string) => boolean;
  download: (id: string, signal: AbortSignal, localOnly?: boolean) => Promise<Uint8Array>;
  delivery?: () => AdaptiveDeliveryPolicy | undefined;
  has?: (id: string) => boolean;
  audio: HTMLAudioElement;
  acquire: (id: string, origin?: 'auto' | 'manual') => void;
  release: () => void;
  beforeClear?: () => void;
  onAutomaticEnd?: () => void;
  onUserPause?: () => void;
  onUserPlay?: () => void;
  programmeSelect?: (id:string,origin:'auto'|'manual')=>boolean | void;
  programmeReady?: (id:string,origin:'auto'|'manual')=>void;
  programmeEnd?: (id:string,reason:'ended'|'error')=>void;
  programmePause?: ()=>boolean;
  programmeResume?: ()=>void;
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
  let selected: {card: ClipAudioAssetCard; url: string; timer: ReturnType<typeof setTimeout>; handlers: [string, EventListener][]; ready: boolean; preparationTimer?: ReturnType<typeof setTimeout>; retryPreparation: boolean; checkReady: () => void; savePosition?:()=>void; restorePosition?:()=>void; positionReady?:(retry:()=>void)=>boolean; disposePosition?:()=>void} | undefined;
  let playAttempt = 0;
  let userPaused = false, releasedAutomatic = false;
  let origin: 'auto' | 'manual' | undefined;
  let admission: {policy: AdaptiveDeliveryPolicy; id?: number; local: boolean; timeout?: number} | undefined;
  const positions = new Map<string,{signature:string;time:number}>();
  const autoFailed = new Map<string, {expiry:number;next:number;attempt:number}>();
  const autoPlayed = new Map<string, number>();
  const trim = <T>(map:Map<string,T>) => { while(map.size>128) map.delete(map.keys().next().value!); };
  const recordFailure = (id:string, expiry:number) => {
    const attempt=Math.min(3,(autoFailed.get(id)?.attempt ?? 0)+1);
    autoFailed.set(id,{expiry,next:now()+[5000,15000,60000][attempt-1],attempt}); trim(autoFailed);
  };
  const mono = () => performance.now();
  const cancelAdmission = () => { if (admission?.id !== undefined) admission.policy.cancel(admission.id); admission = undefined; };
  const localCurrent = () => !!ctx.clickOnly && !!ctx.localPlaybackCurrent?.();
  const playbackCurrent = () => ctx.current() || localCurrent();
  const cardFor = (id: string) => ctx.cards().find(c => c.clipId === id && c.expiresAtMs > now());
  const notify = () => ctx.changed();
  const userEvent = (callback: (() => void) | undefined) => { try { callback?.(); } catch { /* Playback cleanup must not depend on observers. */ } };
  const take = (id: string) => { owned = true; ctx.acquire(id, origin); };
  const release = () => { if (owned) { owned = false; ctx.release(); } };

  function clearPlayer() {
    playAttempt++;
    const old = selected; releasedAutomatic = false;
    if (!old) return;
    old.savePosition?.(); old.disposePosition?.(); selected = undefined;
    ctx.beforeClear?.(); clearTimeout(old.timer); clearTimeout(old.preparationTimer);
    for (const [name, fn] of old.handlers) audio.removeEventListener(name, fn);
    try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch { /* Finish releasing the URL. */ }
    URL.revokeObjectURL(old.url);
  }
  function stop(text = '') {
    const stoppedId=selected?.card.clipId ?? pending ?? active?.id;
    if(stoppedId)ctx.programmeEnd?.(stoppedId,'error');
    epoch++; reconnecting = false; pending = undefined; waiting = undefined; cancelAdmission(); active?.abort.abort(); if (active) clearTimeout(active.timer); clearPlayer();
    paused = blocked = userPaused = false; release(); origin = undefined;
    if (text) ctx.status(text);
    notify();
  }
  function prepareManual(current: NonNullable<typeof selected>, armTimeout = true) {
    clearTimeout(current.preparationTimer);
    const valid = () => selected === current && origin === 'manual' && !reconnecting && playbackCurrent() && cardFor(current.card.clipId)?.signature === current.card.signature && audio.getAttribute('src') === current.url;
    const offerRetry = () => {
      if (!valid() || current.ready) return;
      current.retryPreparation = true; paused = userPaused = true;
      ctx.status('Sound is taking longer to prepare. Press Play this audio to retry.'); notify();
    };
    if (!valid()) return;
    current.preparationTimer = undefined;
    if (armTimeout) {
      const timer = setTimeout(() => { if (current.preparationTimer === timer) { current.preparationTimer = undefined; if (valid() && !paused && !userPaused) current.checkReady(); offerRetry(); } }, 10_000);
      current.preparationTimer = timer;
    }
    try { audio.load(); } catch { clearTimeout(current.preparationTimer); current.preparationTimer = undefined; offerRetry(); }
  }
  function resume() {
    userPaused = false;
    const current = selected;
    if (!current) { if (pending || active) { paused = blocked = false; pump(); notify(); } return; }
    if (!playbackCurrent() || cardFor(current.card.clipId)?.signature !== current.card.signature) { stop('This audio clip is no longer available.'); return; }
    if (ctx.programmeReady && !current.ready) {
      if (origin === 'manual') {
        paused = blocked = userPaused = false; current.retryPreparation = false;
        // Native readiness may have changed without a delivered canplay event.
        current.checkReady();
        if (selected === current && !current.ready && !paused && !userPaused) {
          ctx.status('Preparing audio…'); notify();
          if (selected === current && !paused && !userPaused) prepareManual(current);
        }
      } else { paused = blocked = false; ctx.status('Waiting for the sound clip to become ready.'); notify(); }
      return;
    }
    const firstOwnership = !owned;
    if (!owned && ctx.programmeSelect?.(current.card.clipId,origin??'manual') === false) return;
    if (selected !== current || !playbackCurrent() || cardFor(current.card.clipId)?.signature !== current.card.signature) return;
    if (!owned) take(current.card.clipId); paused = blocked = false;
    if (selected !== current || !owned || !playbackCurrent()) return;
    if (firstOwnership && ctx.programmeReady) { ctx.programmeReady(current.card.clipId,origin??'manual'); notify(); return; }
    if(ctx.programmeResume){ctx.programmeResume();notify();return}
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
    if (active || paused || !pending || (!ctx.current() && !(origin==='manual' && localCurrent() && ctx.downloadVerifiedLocal))) return;
    const offline = !ctx.current();
    if (reconnecting && !offline) return;
    const id = pending;
    const localRead = origin==='manual' && localCurrent() && !!ctx.downloadVerifiedLocal && (offline || !!ctx.hasVerifiedLocal?.(id));
    const sourceCard = cardFor(id);
    const card = sourceCard ? {...sourceCard,audioDescriptor:{...sourceCard.audioDescriptor}} : undefined;
    if (!card) { pending = undefined; cancelAdmission(); release(); origin=undefined; ctx.status('This audio clip is no longer available.'); notify(); return; }
    if (!localRead && !ctx.usable(id)) {
      if (origin === 'auto') { pending=undefined; cancelAdmission(); release(); origin=undefined; notify(); return; }
      if (waiting !== id) { waiting = id; ctx.status('Waiting for a participant with this sound clip.'); notify(); }
      return;
    }
    waiting = undefined; pending = undefined;
    const stamp = epoch, abort = new AbortController(), reserved = admission; admission = undefined;
    if (reserved?.id !== undefined && !reserved.policy.begin(reserved.id, mono())) { reserved.policy.cancel(reserved.id); release(); origin=undefined; notify(); return; }
    const timer = setTimeout(() => abort.abort(), Math.max(1, Math.min(reserved?.timeout ?? 300_000, card.expiresAtMs - now())));
    active = {id, abort, timer};
    ctx.status(localRead?'Reading saved audio…':'Getting the selected sound clip from a participant…'); notify();
    const valid = () => stamp === epoch && !abort.signal.aborted && (localRead ? localCurrent() : ctx.current()) && cardFor(id)?.signature === card.signature;
    let failureRecorded=false;
    const failed = () => {
      if (stamp !== epoch || failureRecorded) return;
      failureRecorded=true;
      if (origin==='auto') recordFailure(id,card.expiresAtMs);
      ctx.status(localRead?'Saved audio could not be read. Try again when a participant has it.':'The sound clip could not be retrieved. Try again when a participant has it.'); release(); origin=undefined; notify();
    };
    const onAbort=()=>failed();
    abort.signal.addEventListener('abort',onAbort,{once:true});
    void (async () => {
      try {
        const bytes = await (localRead ? ctx.downloadVerifiedLocal!(id,abort.signal) : ctx.download(id, abort.signal, reserved?.local));
        if (!valid()) { if (stamp === epoch) ctx.status('This audio clip is no longer available.'); return; }
        if (bytes.byteLength !== card.audioDescriptor.lengthBytes) throw Error('Audio size changed.');
        clearPlayer();
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], {type: 'audio/mp4'}));
        if (!valid()) { URL.revokeObjectURL(url); return; }
        const handlers: [string, EventListener][] = [];
        const on = (name: string, fn: EventListener) => { handlers.push([name, fn]); audio.addEventListener(name, fn); };
        const identityCurrent = () => selected?.url === url && stamp === epoch;
        const current = () => identityCurrent() && owned && !releasedAutomatic;
        on('play', () => { if (current() && !audio.paused) { take(id); paused = blocked = userPaused = false; userEvent(ctx.onUserPlay); ctx.status('Playing shared audio.'); notify(); } });
        on('pause', () => { if (current() && !audio.ended) { if(ctx.programmePause?.())return; playAttempt++; const newlyPaused = !userPaused; paused = userPaused = true; if (newlyPaused) userEvent(ctx.onUserPause); ctx.status('Audio paused. Press Play this audio to continue.'); notify(); } });
        on('ended', () => { if (current()) { if(ctx.clickOnly)positions.delete(id);if(selected)selected.savePosition=undefined;ctx.viewingPosition?.(id,card.audioDescriptor.sha256,audio.duration,card.expiresAtMs,null);ctx.programmeEnd?.(id,'ended'); const automatic=origin==='auto';clearPlayer(); paused = blocked = false; ctx.status('Audio clip finished.'); release(); if(automatic)ctx.onAutomaticEnd?.();notify(); } });
        on('error', () => { if (identityCurrent()) { ctx.programmeEnd?.(id,'error'); stop('This audio clip could not play. Choose another clip.'); } });
        const expiry = setTimeout(() => { if (identityCurrent()) stop('Audio clip expired.'); }, Math.max(1, card.expiresAtMs - now()));
        selected = {card, url, timer: expiry, handlers, ready: !ctx.programmeReady, retryPreparation: false, checkReady: () => {}};
        if(ctx.programmeReady){const checkReady = () => {
          if (!identityCurrent() || !valid() || audio.getAttribute('src')!==url || audio.currentSrc!==url || audio.readyState<3 || audio.error) return;
          selected!.ready = true; clearTimeout(selected!.preparationTimer); selected!.preparationTimer = undefined; selected!.retryPreparation = false;
          if (paused || userPaused) ctx.status('Sound is ready. Press Play this audio to listen.');
          notify();
          if (!identityCurrent() || !valid() || paused || userPaused) return;
          const selectedOrigin=origin??'manual';
          if(selectedOrigin==='manual'&&selected?.positionReady&&!selected.positionReady(checkReady))return;
          if (!owned && ctx.programmeSelect?.(id,selectedOrigin) === false) {
            if (identityCurrent() && origin===selectedOrigin && selectedOrigin==='auto') { autoPlayed.delete(id); recordFailure(id,card.expiresAtMs); clearPlayer(); origin=undefined; notify(); }
            return;
          }
          if (!identityCurrent() || paused || userPaused || !valid() || origin!==selectedOrigin) return;
          if (selectedOrigin==='auto') autoFailed.delete(id);
          if (!owned) take(id);
          if (current() && valid()) ctx.programmeReady?.(id,selectedOrigin);
        };selected.checkReady = checkReady;on('canplay',checkReady);audio.preload='auto';}
        if(ctx.clickOnly){
          const position=createMediaPositionLifecycle({
            media:audio,on,current:identityCurrent,owned:()=>selected?.url===url,
            manual:()=>origin==='manual',
            durationMatches:()=>Number.isFinite(audio.duration)&&(!Number.isFinite(card.durationMs)||Math.abs(audio.duration-card.durationMs/1000)<=.25),
            read:()=>{const saved=positions.get(id);return saved?.signature===card.signature?saved.time:ctx.viewingPosition?.(id,card.audioDescriptor.sha256,audio.duration,card.expiresAtMs)},
            write:time=>{ctx.viewingPosition?.(id,card.audioDescriptor.sha256,audio.duration,card.expiresAtMs,time);positions.set(id,{signature:card.signature,time});trim(positions)},
            waitForRead:ctx.waitForPosition,
          });
          selected.savePosition=position.save;selected.restorePosition=position.restore;
          selected.positionReady=position.ready;selected.disposePosition=position.dispose;
        }
        audio.src = url;
        if (origin==='auto') { if (!ctx.programmeReady) autoFailed.delete(id); autoPlayed.set(id,card.expiresAtMs); trim(autoPlayed); }
        if (ctx.programmeReady) {
          ctx.status('Preparing audio…'); notify();
          // Ask the media element to begin preparing this exact verified source.
          if (identityCurrent() && valid() && audio.getAttribute('src') === url) {
            if (origin === 'manual') prepareManual(selected!, !userPaused);
          }
        }
        else if (!paused) resume(); else { ctx.status('Sound is ready. Press Play this audio to listen.'); notify(); }
      } catch {
        failed();
      } finally {
        abort.signal.removeEventListener('abort',onAbort);
        if (reserved?.id !== undefined) reserved.policy.settle(reserved.id, mono(), 0);
        if (active?.abort === abort) { clearTimeout(timer); active = undefined; }
        if (pending) pump();
        else if (!selected && !active) release();
        notify();
      }
    })();
  }
  return {
    select(id: string) {
      if (!playbackCurrent() || !cardFor(id)) return;
      if (selected) ctx.programmeEnd?.(selected.card.clipId,'error');
      epoch++; cancelAdmission(); active?.abort.abort(); clearPlayer(); paused = blocked = userPaused = false; origin='manual';
      release(); pending = id; waiting = undefined; pump(); notify();
    },
    selectAutomatic(id: string): boolean {
      for (const [key, item] of autoFailed) if (item.expiry <= now()) autoFailed.delete(key);
      for (const [key, expiry] of autoPlayed) if (expiry <= now()) autoPlayed.delete(key);
      const card=cardFor(id), policy=ctx.delivery?.();
      if (!ctx.current() || !card || !policy || !ctx.usable(id) || owned || selected || active || pending || paused || (autoFailed.get(id)?.next ?? 0) > now() || autoPlayed.has(id)) return false;
      const local=!!ctx.has?.(id);
      const decision=policy.decide({kind:'audio',bytes:card.audioDescriptor.lengthBytes,local,atMs:mono()});
      if (!decision.allowed) return false;
      admission={policy,id:decision.reservationId,local,timeout:decision.probeTimeoutMs};
      userPaused=false; origin='auto'; pending=id; waiting=undefined; pump(); notify(); return true;
    },
    releaseAutomaticBlock(id:string) {
      if(!owned||origin!=='auto'||!selected||selected.card.clipId!==id||cardFor(id)?.signature!==selected.card.signature||!ctx.current()||userPaused||active||pending||!audio.paused||!audio.muted||audio.getAttribute('src')!==selected.url)return false;
      releasedAutomatic=true;paused=blocked=true;release();notify();return true;
    },
    resumeReleasedAutomatic() {
      const current=selected,id=current?.card.clipId;
      if(!releasedAutomatic||owned||origin!=='auto'||!current||!id||!ctx.current()||userPaused||active||pending||cardFor(id)?.signature!==current.card.signature||audio.getAttribute('src')!==current.url||!audio.paused||!audio.muted)return false;
      const stamp=epoch;
      if(ctx.programmeSelect?.(id,'manual')===false)return false;
      if(epoch!==stamp||selected!==current||!releasedAutomatic||owned||origin!=='auto'||!ctx.current()||userPaused||active||pending||cardFor(id)?.signature!==current.card.signature||audio.getAttribute('src')!==current.url||!audio.paused||!audio.muted)return false;
      releasedAutomatic=false;origin='manual';paused=blocked=false;take(id);
      if(ctx.programmeReady)ctx.programmeReady(id,'manual');else resume();
      notify();return true;
    },
    get hasReleasedAutomatic() { return releasedAutomatic; },
    restorePosition() { selected?.restorePosition?.(); },
    pause() { if (!owned && !pending && !active && !selected) return; if (selected) { clearTimeout(selected.preparationTimer); selected.preparationTimer = undefined; } const newlyPaused = !userPaused; paused = userPaused = true; playAttempt++; if (newlyPaused) userEvent(ctx.onUserPause); if (selected) audio.pause(); ctx.status('Audio paused.'); notify(); },
    resume,
    stop,
    suspend() {
      if (origin === 'auto') { stop(); return; }
      if(ctx.clickOnly){
        // A verified, manually selected sound may be playing or deliberately
        // paused. Preserve the loaded element in both cases; reconnect must not
        // call play or discard its position. Unready work still cannot start.
        const keep=!!selected&&origin==='manual'&&!!ctx.localPlaybackCurrent?.()&&
          cardFor(selected.card.clipId)?.signature===selected.card.signature&&
          (ctx.canContinueLocal?.()===true || (owned&&selected.ready&&audio.paused&&audio.getAttribute('src')===selected.url));
        if(!keep)stop(selected||pending||active?'Reconnected media is paused. Press Play to resume.':'');
        else{active?.abort.abort();pending=undefined;waiting=undefined}
        reconnecting=true;notify();return;
      }
      reconnecting = true;
      if (selected && origin === 'manual' && !selected.ready) { clearTimeout(selected.preparationTimer); selected.preparationTimer = undefined; selected.retryPreparation = true; paused = userPaused = true; ctx.status('Sound preparation was interrupted. Press Play this audio to retry.'); }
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
    canTakeManualControl(id:string,url:string) { return !!selected && selected.card.clipId===id && selected.url===url && audio.getAttribute('src')===url && cardFor(id)?.signature===selected.card.signature; },
    canPresent(id:string) { const current=selected; return !!current && current.card.clipId===id && current.ready && playbackCurrent() && cardFor(id)?.signature===current.card.signature && (!ctx.has || ctx.has(id)) && audio.getAttribute('src')===current.url && audio.currentSrc===current.url && audio.readyState>=3 && !audio.error; },
    takeManualControl(id:string,url:string) { if(!selected || selected.card.clipId!==id || selected.url!==url || audio.getAttribute('src')!==url || cardFor(id)?.signature!==selected.card.signature)return false; origin='manual'; return true; },
    get selection() { const id = selected?.card.clipId ?? pending ?? (active?.abort.signal.aborted ? undefined : active?.id); return id ? {clipId: id} : undefined; },
    get selectionGeneration() { return epoch; },
    get busy() { return !!active || !!pending; },
    get canResume() { return (!!selected && (paused || blocked || selected.retryPreparation)) || (paused && !!(pending || active)); },
    get ownsPlayback() { return owned; },
    get userPaused() { return userPaused; },
    get origin() { return owned || pending || active || selected ? origin : undefined; },
  };
}
