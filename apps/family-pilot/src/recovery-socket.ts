import {validateArchiveMembershipDelta} from './app-audio-archive-lifecycle';
import {createRoomMembershipReader, isRoomPeer, isRoomPeerId} from './room-membership';
import {validateWelcomeIceConfig} from './ice-config';

/** Wait for a recovery socket to open before handing it to its owner. */
export function awaitOpenRecoverySocket(socket: WebSocket, signal: AbortSignal, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      try { socket.close(); } catch { /* already closed or closing */ }
      reject(new Error(message));
    };
    const onOpen = () => {
      if (settled) return;
      if (signal.aborted) return fail('Recovery socket aborted');
      // A queued open event may arrive after the socket has closed.
      if (socket.readyState !== 1) return fail('Recovery socket is not open');
      settled = true;
      cleanup();
      resolve();
    };
    const onClose = () => fail('Recovery socket closed before opening');
    const onError = () => fail('Recovery socket failed before opening');
    const onAbort = () => fail('Recovery socket aborted');

    socket.addEventListener('open', onOpen);
    socket.addEventListener('close', onClose);
    socket.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort);
    if (signal.aborted) return onAbort();
    if (socket.readyState === 1) return onOpen();
    if (socket.readyState !== 0) return onClose();
    timer = setTimeout(() => fail('Recovery socket open timed out'), timeoutMs);
  });
}

export const STARTUP_CONTROL_LIMITS = { count: 64, bytes: 1024 * 1024, frame: 30 * 1024 };

export interface RecoveryWelcome {
  assertReady(): void;
  /** Consume arrival order, including frames delivered during asynchronous room teardown. */
  adopt(receive: (event: MessageEvent<string>) => Promise<void>): Promise<void>;
  dispose(): void;
}

type RecoveryRoom = {roomId: string; sourceKey: string; profile?: string; expectedExpiresAt?: number; expectedDeadlineMono?: number; allowKeepingPeer?:boolean};
type RecoveryRole = 'host' | 'viewer';
type RecoveryRejection = 'denied' | 'unconfirmed';
const accessDenialCodes = new Set(['unauthorized', 'access-denied', 'room-expired']);
export class RoomAdmissionError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
export function isRecoveryAccessDenied(code: unknown): boolean {
  return typeof code === 'string' && accessDenialCodes.has(code);
}
// Only the trusted coordinator's compatible room welcome permits replacement.
function matchesWelcome(m: any, room: RecoveryRoom, role: RecoveryRole, priorRevision: number) {
  return m.roomId === room.roomId && m.sourceKey === room.sourceKey && m.role === role &&
    m.profile === room.profile && m.head === null && isRoomPeerId(m.selfId) &&
    Number.isSafeInteger(m.expiresAtMs) && m.expiresAtMs > Date.now() &&
    Number.isSafeInteger(m.revision) && m.revision >= 0 && (m.participants !== undefined || priorRevision <= m.revision);
}

export function awaitRoomSwitchWelcome(
  socket: WebSocket, signal: AbortSignal, room: RecoveryRoom, authenticate: () => void, timeoutMs?: number,
) {
  return awaitRecoveryWelcome(socket, signal, room, 'viewer', authenticate, () => {}, () => {}, timeoutMs, true);
}

/** Authenticate a candidate without disturbing still-authorised RTC lanes. */
export function awaitRecoveryWelcome(socket: WebSocket, signal: AbortSignal, room: RecoveryRoom, role: RecoveryRole,
    authenticate: () => void, rejected: (status: RecoveryRejection) => void, departed: (id: string, revision: number) => void,
    timeoutMs = 15_000, switching = false): Promise<RecoveryWelcome> {
  return new Promise((resolve, reject) => {
    const frames: MessageEvent<string>[] = [];
    const revisions = new Map<string, number>();
    let membershipFloor = 0, priorRevision = 0;
    let expiresAtMs = 0;
    let bytes = 0, count = 0, welcomed = false, adopting = false, disposed = false, failure: Error | undefined;
    let roster: ReturnType<typeof createRoomMembershipReader> | undefined;
    const admissionPeers = new Set<string>();
    const peerChanges = new Map<string, {available:boolean;revision:number}>();
    const availableForSwitch=(peer:{role:string})=>peer.role==='host'||room.allowKeepingPeer===true&&peer.role==='viewer';
    const encoder = new TextEncoder();
    const timer = setTimeout(() => fail('Room recovery welcome timed out'), timeoutMs);

    function dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      socket.removeEventListener('error', onError);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('message', onMessage);
      frames.length = 0;
      revisions.clear();
      peerChanges.clear();
      admissionPeers.clear();
      roster = undefined;
    }
    function fail(reason: string | Error) {
      if (disposed) return;
      failure = typeof reason === 'string' ? new Error(reason) : reason;
      dispose();
      socket.close();
      reject(failure);
    }
    function onAbort() { fail('Room recovery cancelled'); }
    function onError() { fail('Room recovery socket unavailable'); }
    function onClose(event: CloseEvent) {
      if ((switching || role === 'host') && event.code === 1008 && event.reason === 'Room expired') {
        if (!switching) rejected('denied');
        return fail(new RoomAdmissionError('room-expired', 'This room has ended.'));
      }
      if (event.code === 1008) rejected(event.reason === 'Room expired' ? 'denied' : 'unconfirmed');
      fail('Room recovery socket closed');
    }
    function assertReady() {
      if (!welcomed || disposed || socket.readyState !== 1) {
        throw failure ?? new Error('The room connection closed');
      }
      if (expiresAtMs <= Date.now() || (room.expectedDeadlineMono !== undefined && performance.now() >= room.expectedDeadlineMono)) throw new RoomAdmissionError('room-expired', 'This room has ended.');
      if (switching && !admissionPeers.size)
        throw new RoomAdmissionError('room-unavailable', 'The sharer is temporarily away.');
    }
    async function adopt(receive: (event: MessageEvent<string>) => Promise<void>) {
      if (adopting) throw new Error('The room connection is already in use');
      assertReady();
      adopting = true;
      while (frames.length) {
        await receive(frames.shift()!);
        if (disposed || socket.readyState !== 1) throw failure ?? new Error('Room recovery socket closed');
      }
      dispose();
      socket.onmessage = event => { void receive(event); };
    }
    function onMessage(event: MessageEvent) {
      const raw = event.data;
      if (typeof raw !== 'string' || raw.length > STARTUP_CONTROL_LIMITS.frame) return fail('Invalid room recovery frame');
      const length = encoder.encode(raw).byteLength;
      if (length > STARTUP_CONTROL_LIMITS.frame) return fail('Room recovery buffer full');
      try {
        const m = JSON.parse(raw);
        // Snapshots have their own admission count, page validation and deadline.
        // Only interleaved control traffic consumes the transient adoption buffer.
        if (m?.type !== 'membership-page') {
          if (count >= STARTUP_CONTROL_LIMITS.count || bytes + length > STARTUP_CONTROL_LIMITS.bytes)
            return fail('Room recovery buffer full');
          count++;
          bytes += length;
        }
        let complete: ReturnType<NonNullable<typeof roster>['result']>;
        if (m?.type === 'error') {
          if (switching && ['invitation-used', 'room-full', 'room-unavailable', 'room-ended', 'room-expired', 'room-sharing-stopped', 'room-host-away'].includes(m.code)) {
            const message = typeof m.message === 'string' ? m.message : 'Could not join this room.';
            return fail(new RoomAdmissionError(m.code, message));
          }
          if (role === 'host' && isRecoveryAccessDenied(m.code)) {
            rejected('denied');
            return fail(new RoomAdmissionError(m.code, m.code === 'room-expired' ? 'This room has ended.' : 'Room access ended.'));
          }
          if (m.code !== 'room-full' && !(role === 'host' && m.code === 'owner-active'))
            rejected(isRecoveryAccessDenied(m.code) ? 'denied' : 'unconfirmed');
          return fail('Room recovery request rejected');
        }
        if (m?.type === 'welcome') {
          if (role === 'host' && room.expectedExpiresAt !== undefined &&
              (m.expiresAtMs !== room.expectedExpiresAt || m.expiresAtMs <= Date.now() ||
               (room.expectedDeadlineMono !== undefined && performance.now() >= room.expectedDeadlineMono)))
            return fail(new RoomAdmissionError('room-expired', 'This room has ended.'));
          if (roster || !matchesWelcome(m, room, role, priorRevision)) return fail('Invalid room recovery welcome');
          validateWelcomeIceConfig(m);
          try {
            roster = createRoomMembershipReader(m);
            complete = roster.result();
          } catch { return fail('Invalid room recovery welcome'); }
          expiresAtMs = m.expiresAtMs;
          membershipFloor = m.revision;
          for (const [id, revision] of revisions) if (revision <= membershipFloor) revisions.delete(id);
        } else if (m?.type === 'membership-page') {
          if (!roster || welcomed) return fail('Unexpected room membership page');
          complete = roster.receive(m);
        } else if (m?.type === 'peer-left' || m?.type === 'peer-joined') {
          if (m.type === 'peer-joined' && !isRoomPeer(m.peer)) return fail('Invalid room membership update');
          const id = m.type === 'peer-left' ? m.id : m.peer.id;
          const disposition = validateArchiveMembershipDelta(id, m.revision, membershipFloor, revisions,
            STARTUP_CONTROL_LIMITS.count, () => fail('Invalid room membership update'));
          if (disposition !== 'apply') return;
          priorRevision = Math.max(priorRevision, m.revision);
          if (switching) {
            const available=m.type==='peer-joined'&&availableForSwitch(m.peer);
            if (!welcomed) peerChanges.set(id,{available,revision:m.revision});
            else if (available) admissionPeers.add(id);
            else admissionPeers.delete(id);
          }
          if (m.type === 'peer-left') departed(id, m.revision);
        } else if (!welcomed && m?.type !== 'signal') {
          return fail('Unexpected room recovery message');
        }
        frames.push(event);
        if (complete) {
          for (const peer of complete) if (availableForSwitch(peer)) admissionPeers.add(peer.id);
          for (const [id, {available,revision}] of peerChanges) {
            if (revision <= membershipFloor) continue;
            if (available) admissionPeers.add(id);
            else admissionPeers.delete(id);
          }
          peerChanges.clear();
          if (switching && !admissionPeers.size)
            return fail(new RoomAdmissionError('room-unavailable', 'The sharer is temporarily away.'));
          welcomed = true;
          // A recovery handover aborts its old session's signal. A switch has a separate signal.
          if (!switching) signal.removeEventListener('abort', onAbort);
          resolve({assertReady, adopt, dispose});
        }
      } catch { fail('Invalid room recovery message'); }
    }
    socket.addEventListener('message', onMessage);
    socket.addEventListener('close', onClose);
    socket.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort, {once: true});
    if (signal.aborted || socket.readyState !== 1) return onAbort();
    try { authenticate(); } catch { onError(); }
  });
}
