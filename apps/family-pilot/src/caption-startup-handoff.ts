import type {ClipCard} from './clip-contract';

type ClipIdentity = Pick<ClipCard, 'clipId' | 'signature'>;
type CaptionSource = {
  ready(): boolean;
  current(): boolean;
  card(id: string): ClipCard | undefined;
  enqueue(card: ClipCard): void;
};

/** Remember the opening and latest clips while the local speech model prepares.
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
          source.enqueue(card);
        }
      }
    } finally {
      dispatching = false;
    }
  }

  return {
    offer(card: ClipCard) {
      const expected = generation;
      if (!source.current() || generation !== expected) return;
      const ref = {clipId: card.clipId, signature: card.signature};
      if (!first) first = ref;
      else if (first.clipId !== ref.clipId || first.signature !== ref.signature) latest = ref;
      flush();
    },
    flush,
    clear() {
      generation++;
      first = latest = undefined;
    },
  };
}
