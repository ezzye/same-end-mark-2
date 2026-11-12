// Test-only injection below the real room queue. It never alters incoming data,
// peer state, media bytes, clocks, or any other outgoing message type.
export function installMetadataSendFault({types, holdMs, armed = true}) {
  const allowed = ['live-audio-hello', 'live-audio-rendition-subscribe', 'clip-rendition-hello', 'clip-rendition-ack', 'live-audio-head', 'live-audio-rendition-head'];
  if (!Array.isArray(types) || types.length < 1 || types.length > 2 || new Set(types).size !== types.length || types.some(type => !allowed.includes(type)) || typeof armed !== 'boolean' || !Number.isSafeInteger(holdMs) || holdMs < 11000 || holdMs > 15000)
    throw Error('Invalid metadata fault profile');
  if (window.sameEndMetadataFault) throw Error('Metadata fault already installed');
  const nativeSend = RTCDataChannel.prototype.send;
  let firstAt = null, until = null, rejected = 0, sent = 0, lastRejectedAt = null, firstSentAt = null, channel;
  RTCDataChannel.prototype.send = function (data) {
    let selected = false;
    if (typeof data === 'string' && data.length <= 4096) {
      try { selected = armed && types.includes(JSON.parse(data)?.type); } catch { /* Native path handles unrelated frames. */ }
    }
    if (!selected) return Reflect.apply(nativeSend, this, [data]);
    const now = performance.now();
    channel = this;
    if (firstAt === null) { firstAt = now; until = now + holdMs; }
    if (now < until) {
      rejected = Math.min(1000000, rejected + 1); lastRejectedAt = now;
      throw new DOMException('Generated metadata backpressure', 'OperationError');
    }
    const result = Reflect.apply(nativeSend, this, [data]);
    sent = Math.min(1000000, sent + 1); firstSentAt ??= now;
    return result;
  };
  window.sameEndMetadataFault = {
    arm: () => { if (firstAt !== null) throw Error('Metadata fault already started'); armed = true; },
    snapshot: () => ({types: [...types], armed, holdMs, firstAt, until, rejected, sent, lastRejectedAt, firstSentAt,
      channelState: channel?.readyState ?? null, roomChatChannel: channel?.label?.endsWith('room-chat-1') ?? false}),
  };
}
