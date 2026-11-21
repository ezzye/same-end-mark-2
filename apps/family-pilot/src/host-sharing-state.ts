type Sharing = 'active' | 'stopped';
type Channel = Pick<WebSocket, 'send'>;

/** Capture outlives a control-socket renewal. Replay only this room's latest state. */
export function createHostSharingState() {
  let room = '', state: Sharing | undefined, socket: Channel | undefined;
  let sequence = 0, acknowledged = false;
  const tell = () => {
    if (!socket || !state || acknowledged) return;
    try { socket.send(JSON.stringify({type: 'room-sharing', state, sequence})); }
    catch { /* The next welcome or heartbeat retries the latest state. */ }
  };
  return {
    connect(id: string, channel: Channel) {
      if (id !== room) state = undefined;
      room = id;
      socket = channel;
      sequence = 1;
      acknowledged = false;
      tell();
    },
    disconnect(channel: Channel) { if (socket === channel) socket = undefined; },
    set(id: string, value: Sharing) {
      if (!id || room !== id || state === value || (value === 'stopped' && state !== 'active')) return;
      state = value;
      ++sequence;
      acknowledged = false;
      tell();
    },
    acknowledge(channel: Channel, value: unknown, seq: unknown) {
      if (acknowledged || socket !== channel || value !== state || seq !== sequence) return false;
      acknowledged = true;
      return true;
    },
    retry: tell,
    clear() { room = ''; state = undefined; socket = undefined; acknowledged = false; },
  };
}
