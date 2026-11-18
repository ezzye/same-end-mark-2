import type {ClipCard} from './clip-contract';
import {validClipFocus, type ClipFocus} from './clip-focus';

type ClipIdentity = Pick<ClipCard, 'clipId' | 'signature'> & {focus?: ClipFocus};
type CaptionSource = {
  ready(): boolean;
  current(): boolean;
  card(id: string): ClipCard | undefined;
  enqueue(card: ClipCard, focus?: ClipFocus): void;
};

/** Keep the opening clip and the latest incident (or latest routine clip) during warm-up.
 * The caption controller takes over scheduling once speech is ready. */
export function createCaptionStartupHandoff(source: CaptionSource) {
  let first: ClipIdentity | undefined;
  let latest: ClipIdentity | undefined;
  let generation = 0;
  let dispatching = false;

  function readyFor(expected: number) {
    return source.current() && source.ready() && generation === expected;
  }

  function flush() {
    if (dispatching) return;
    dispatching = true;
    try {
      while (first) {
        const expected = generation;
        if (!readyFor(expected)) return;
        const ref = first;
        first = latest;
        latest = undefined;

        const card = source.card(ref.clipId);
        if (readyFor(expected) && card?.signature === ref.signature && card.expiresAtMs > Date.now()) {
          source.enqueue(card, ref.focus);
        }
      }
    } finally {
      dispatching = false;
    }
  }

  return {
    offer(card: ClipCard, focus?: ClipFocus) {
      const expected = generation;
      if (!source.current() || generation !== expected) return;
      if (focus !== undefined && (!focus || !validClipFocus(focus, card.durationMs))) return;
      const ref = {clipId: card.clipId, signature: card.signature, focus: focus && {...focus}};
      if (!first) first = ref;
      else if (first.clipId === ref.clipId && first.signature === ref.signature) {
        if (ref.focus) first = ref;
      } else {
        const held = latest;
        if (held?.focus && !ref.focus) {
          const heldCard = source.card(held.clipId);
          if (!source.current() || generation !== expected || latest !== held) return;
          if (heldCard?.signature === held.signature && heldCard.expiresAtMs > Date.now()) {
            flush();
            return;
          }
        }
        latest = ref;
      }
      flush();
    },
    flush,
    clear() {
      generation++;
      first = latest = undefined;
    },
  };
}
