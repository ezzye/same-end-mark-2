export type MediaSourceConstructor = {
  new (): MediaSource;
  isTypeSupported(mime: string): boolean;
};

function constructors(): MediaSourceConstructor[] {
  const w = window as unknown as {
    ManagedMediaSource?: MediaSourceConstructor;
    MediaSource?: MediaSourceConstructor;
  };
  return [w.ManagedMediaSource, w.MediaSource].filter(
    (candidate): candidate is MediaSourceConstructor =>
      typeof candidate === "function" &&
      typeof candidate.isTypeSupported === "function",
  );
}

export class ViewingUnavailableError extends Error {
  constructor(message = "This device or browser cannot play this cast’s video format. Update your browser or try another device.") {
    super(message);
  }
}

export function checkRoomCapabilities(): void {
  if (
    typeof RTCPeerConnection !== "function" ||
    typeof WebSocket !== "function" ||
    !globalThis.isSecureContext ||
    typeof globalThis.crypto?.subtle?.digest !== "function" ||
    typeof globalThis.crypto.randomUUID !== "function" ||
    typeof globalThis.crypto.getRandomValues !== "function"
  ) {
    throw new Error(
      "This browser cannot join the room. Update your device and browser, open the invitation in a regular browser, or try another device.",
    );
  }
}

export function checkViewerCapabilities(): void {
  checkRoomCapabilities();
  if (!constructors().length) throw new ViewingUnavailableError();
}

export function selectMediaSource(mime: string): MediaSourceConstructor {
  for (const candidate of constructors()) {
    try {
      if (candidate.isTypeSupported(mime)) return candidate;
    } catch {
      // Try the other implementation.
    }
  }
  throw new ViewingUnavailableError();
}
