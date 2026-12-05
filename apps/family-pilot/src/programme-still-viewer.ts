import type {AdaptiveDeliveryPolicy} from './adaptive-delivery';
import {validateClipJpeg} from './clip-jpeg';
import type {ProgrammeStillCard} from './programme-still-contract';
import {matchesProgrammeStill, validSharedPost} from './shared-post-reference';

export type ProgrammePicture = Readonly<{card: ProgrammeStillCard; url: string; blob: Blob}>;
export type ProgrammePictureState = 'unavailable' | 'offered' | 'loading' | 'failed' | 'ready';

type Options = {
  list: () => readonly ProgrammeStillCard[];
  has: (id: string) => boolean;
  available: (id: string) => number;
  download: (id: string, signal: AbortSignal, localOnly?: boolean) => Promise<Uint8Array>;
  current: () => boolean;
  changed: () => void;
  delivery?: () => AdaptiveDeliveryPolicy | undefined;
  bulkClock?: () => (()=>number)|undefined;
  holdRemoteAutomatic?: () => boolean;
};

const MANUAL_LOAD_TIMEOUT_MS = 10_000;
const AUTO_LOAD_TIMEOUT_MS = 60_000;
const DISCOVERY_SETTLE_MS = 180;
const LINK_PRIORITY_MS = 3_000;
const newer = (a: ProgrammeStillCard, b: ProgrammeStillCard) =>
  a.capturedAtMs - b.capturedAtMs || a.issuedAtMs - b.issuedAtMs || a.stillId.localeCompare(b.stillId);

/** Stage a single photo at a time. Automatic loading considers only the live edge
 * or the exact photo named in a shared link. An explicit request can load history. */
export function createProgrammeStillViewer(options: Options) {
  let cards = new Map<string, ProgrammeStillCard>();
  const pictures = new Map<string, ProgrammePicture>();
  const failed = new Map<string, {card: ProgrammeStillCard; availability: number}>();
  let auto = false, suspended = false, target: string | undefined;
  let targetUntil: number | undefined;
  let newest: ProgrammeStillCard | undefined, manual: string | undefined;
  let nextAutomaticAt = 0;
  let active: {card: ProgrammeStillCard; abort: AbortController; manual: boolean} | undefined;
  let scheduled: ReturnType<typeof setTimeout> | undefined, scheduledAt = Infinity;
  let expiry: ReturnType<typeof setTimeout> | undefined, expiryAt = Infinity;

  const current = () => !suspended && options.current();
  const availability = (id: string) => options.has(id) ? Infinity : options.available(id);
  const cardFor = (id: string) => {
    const card = cards.get(id);
    return card && card.expiresAtMs > Date.now() ? card : undefined;
  };
  const get = (id: string) => {
    const picture = pictures.get(id);
    return picture && picture.card === cardFor(id) ? picture : undefined;
  };

  function revoke(id: string) {
    const picture = pictures.get(id);
    if (!picture) return;
    pictures.delete(id);
    URL.revokeObjectURL(picture.url);
  }

  function schedule(delay = 0) {
    if (!current() || !Number.isFinite(delay)) return;
    const wait = Math.max(0, Math.min(60_000, delay)), at = performance.now() + wait;
    if (scheduled && scheduledAt <= at) return;
    clearTimeout(scheduled);
    scheduledAt = at;
    scheduled = setTimeout(() => { scheduled = undefined; scheduledAt = Infinity; pump(); }, wait);
  }

  function refresh() {
    const now = Date.now();
    const list = options.list().filter(card => card.expiresAtMs > now);
    cards = new Map(list.map(card => [card.stillId, card]));
    let removed = false;
    for (const [id, picture] of pictures) {
      if (cards.get(id) !== picture.card) { revoke(id); removed = true; }
    }
    for (const [id, failure] of failed) {
      if (cards.get(id) !== failure.card || availability(id) !== failure.availability) failed.delete(id);
    }
    if (active && cards.get(active.card.stillId) !== active.card) active.abort.abort();
    for (const card of list) {
      if (!newest || newer(card, newest) > 0) {
        newest = card;
        nextAutomaticAt = performance.now() + DISCOVERY_SETTLE_MS;
      }
    }
    const nextExpiry = Math.min(...list.map(card => card.expiresAtMs));
    if (nextExpiry !== expiryAt) {
      clearTimeout(expiry);
      expiryAt = nextExpiry;
      if (Number.isFinite(nextExpiry)) expiry = setTimeout(() => {
        expiryAt = Infinity;
        refresh();
        options.changed();
      }, Math.min(nextExpiry - now + 1, 2_147_483_647));
    }
    if (removed) options.changed();
    if (auto || manual) schedule();
  }

  function pump() {
    if (active || !current()) return;
    const request = manual;
    const deliberate = request !== undefined;
    let card: ProgrammeStillCard | undefined;
    if (deliberate) {
      card = cardFor(request);
      manual = undefined;
    } else if (auto) {
      const at = performance.now();
      const wait = nextAutomaticAt - at;
      if (wait > 0) { schedule(wait); return; }
      const reference = target;
      const linked = reference && [...cards.values()].find(entry => matchesProgrammeStill(reference, entry));
      const pendingLink = reference && (!linked || !get(linked.stillId) && !failed.has(linked.stillId));
      if (pendingLink && linked && availability(linked.stillId) > 0) card = linked;
      else if (pendingLink) {
        targetUntil ??= at + LINK_PRIORITY_MS;
        if (targetUntil > at) { schedule(targetUntil - at); return; }
      }
      card ??= newest;
    }
    if (!card || cardFor(card.stillId) !== card || pictures.has(card.stillId) ||
        availability(card.stillId) <= 0 || (!deliberate && failed.has(card.stillId))) return;
    const id = card.stillId, local = options.has(id);
    if (!deliberate && !local && options.holdRemoteAutomatic?.()) return;
    const policy = deliberate ? undefined : options.delivery?.();
    const at = performance.now();
    const decision = policy?.decide({kind:'image', bytes:card.imageDescriptor.lengthBytes, local, atMs:at});
    if (decision && !decision.allowed) { schedule(decision.retryAtMs - at); return; }
    const reservation = decision?.reservationId;
    if (policy && reservation !== undefined && !policy.begin(reservation, at)) {
      policy.cancel(reservation);
      return;
    }

    const abort = new AbortController();
    const job = {card, abort, manual:deliberate};
    active = job;
    options.changed();
    let timedOut = false;
    const clock=local?undefined:options.bulkClock?.();
    const timeoutMs=deliberate?MANUAL_LOAD_TIMEOUT_MS:decision?.probeTimeoutMs??AUTO_LOAD_TIMEOUT_MS;
    const deadline=(clock?.()??0)+timeoutMs;
    let timer:ReturnType<typeof setTimeout>;
    const timeout=()=>{
      const remaining=clock?deadline-clock():0;
      if(!abort.signal.aborted&&remaining>0){timer=setTimeout(timeout,remaining);return;}
      if(abort.signal.aborted)return;
      timedOut = true;
      abort.abort();
      if (current() && cardFor(id) === card) {
        failed.set(id, {card, availability:availability(id)});
        options.changed();
      }
    };
    timer=setTimeout(timeout,timeoutMs);
    const valid = () => !abort.signal.aborted && current() && cardFor(id) === card;
    void (async () => {
      try {
        const bytes = await options.download(id, abort.signal, local);
        if (!valid()) return;
        if (bytes.length !== card.imageDescriptor.lengthBytes) throw Error('Photo length mismatch');
        validateClipJpeg(bytes, card);
        if (typeof createImageBitmap !== 'function') throw Error('Photo decoding unavailable');
        const blob = new Blob([bytes as BlobPart], {type:'image/jpeg'});
        const decoded = await createImageBitmap(blob);
        try {
          if (decoded.width !== card.width || decoded.height !== card.height) throw Error('Photo dimensions mismatch');
        } finally { decoded.close(); }
        if (!valid()) return;
        pictures.set(id, {card, blob, url:URL.createObjectURL(blob)});
        failed.delete(id);
      } catch {
        if (valid() || timedOut && current() && cardFor(id) === card) failed.set(id, {card, availability:availability(id)});
      } finally {
        clearTimeout(timer);
        if (policy && reservation !== undefined) policy.settle(reservation, performance.now(), 0);
        if (active === job) active = undefined;
        options.changed();
        schedule();
      }
    })();
  }

  function suspend() {
    suspended = true;
    clearTimeout(scheduled);
    scheduled = undefined;
    scheduledAt = Infinity;
    manual = undefined;
    active?.abort.abort();
  }

  return {
    get, refresh,
    state(id: string): ProgrammePictureState {
      if (get(id)) return 'ready';
      if (!current() || !cardFor(id)) return 'unavailable';
      if (manual === id || active?.card.stillId === id && !active.abort.signal.aborted) return 'loading';
      if (failed.has(id)) return 'failed';
      return availability(id) > 0 ? 'offered' : 'unavailable';
    },
    request(id: string) {
      if (!current() || !cardFor(id) || get(id) || availability(id) <= 0) return;
      if (active?.card.stillId === id && !active.abort.signal.aborted) return;
      failed.delete(id);
      manual = id;
      if (active && !active.manual) active.abort.abort();
      options.changed();
      schedule();
    },
    rejectPicture(id: string, url: string) {
      const picture = get(id);
      if (!picture || picture.url !== url) return;
      revoke(id);
      failed.set(id, {card:picture.card, availability:availability(id)});
      options.changed();
    },
    enableAuto(value: boolean) {
      auto = value;
      suspended = false;
      if (!value && active && !active.manual) active.abort.abort();
      refresh();
    },
    setTarget(ref?: string) {
      target = validSharedPost(ref) && ref.startsWith('still:') ? ref : undefined;
      targetUntil = undefined;
      if (target && active && !active.manual && !matchesProgrammeStill(target, active.card)) active.abort.abort();
      if (auto) schedule();
    },
    suspend,
    clear() {
      suspend();
      auto = false;
      target = undefined;
      newest = undefined;
      cards.clear();
      failed.clear();
      for (const id of pictures.keys()) revoke(id);
      clearTimeout(expiry);
      expiryAt = Infinity;
    },
  };
}
