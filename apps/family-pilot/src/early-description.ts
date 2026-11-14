import { validateClipCard, type ClipCard } from "./clip-contract";

// This optional coordinator hint carries a signed description only. All media
// discovery and transfer remains on the existing peer path.
export function createEarlyDescription(options: {
  roomId: string;
  sourceKey: string;
  expiresAtMs: number;
  role: "host" | "viewer";
  enabled: boolean;
  lookup: boolean;
  current: () => boolean;
  send: (frame: unknown) => void;
  ingest: (card: ClipCard) => boolean;
  observe?: (phase: string, clipId?: string) => void;
}) {
  const { roomId, sourceKey, expiresAtMs } = options;
  let nonce: string | undefined,
    requestedAt = 0,
    ready = false,
    pending: ClipCard | undefined;
  const current = () =>
    options.enabled &&
    options.current() &&
    Number.isSafeInteger(expiresAtMs) &&
    Date.now() < expiresAtMs;
  const checked = (value: unknown) =>
    validateClipCard(value, roomId, sourceKey);
  const observe = (phase: string, id?: string) => options.observe?.(phase, id);
  function apply(card: ClipCard) {
    if (!current()) return;
    try {
      checked(card);
      observe(options.ingest(card) ? "verified" : "rejected", card.clipId);
    } catch {
      observe("rejected");
    }
  }
  return {
    start() {
      if (!current() || options.role !== "viewer" || !options.lookup) return;
      try {
        const random = crypto.getRandomValues(new Uint8Array(16));
        nonce = btoa(String.fromCharCode(...random))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
        requestedAt = Date.now();
        options.send({ type: "description-get", nonce });
        observe("request");
      } catch {
        nonce = undefined;
        observe("miss");
      }
    },
    put(value: unknown) {
      if (!current() || options.role !== "host") return;
      try {
        const card = checked(value);
        options.send({ type: "description-put", card });
      } catch {
        /* Optional hint must not affect publishing. */
      }
    },
    receive(value: any) {
      if (value?.type !== "description-result") return false;
      if (
        !current() ||
        !nonce ||
        value.nonce !== nonce ||
        Object.keys(value).length !== 3 ||
        Date.now() < requestedAt ||
        Date.now() - requestedAt > 10000
      )
        return true;
      nonce = undefined;
      if (value.card === null) {
        observe("miss");
        return true;
      }
      try {
        if (new TextEncoder().encode(JSON.stringify(value.card)).length > 4096)
          throw Error("Description too large");
        const card = checked(value.card);
        if (ready) apply(card);
        else pending = card;
      } catch {
        observe("rejected");
      }
      return true;
    },
    ready() {
      ready = true;
      if (pending) {
        const card = pending;
        pending = undefined;
        apply(card);
      }
    },
  };
}
