// Guests' sources on the host's desk (ADR-137). Someone in the room asks the host to stream their camera, tab or
// video file. The host accepts, looks at it, and may put it on air. The guest's picture and sound go to the host
// alone, over one direct link apart from the stream, Talk and the links that carry posts. The host's device then
// shares what it receives exactly as it shares its own camera, so viewers and everything made from the stream
// (clips, key moments, writing) work as they do for the host's own sources.
//
// A guest asks once. The request stays open until the guest undoes it, the host takes it off the desk, or either
// leaves. While it is open the host may put the source on air and take it off as often as they like. Asking is the
// guest's permission for what goes on air to be transcribed and to appear in the room's posts.
//
// The room's chat channel carries the messages that set this up. The host uses a fresh session for each visit
// and the guest uses a fresh session for each request.

import {hostMonitorSupported} from './host-sound-intent';

export const DESK_TYPE = 'semk2-desk/1';
/** How many guests' requests a desk holds at once, asking or accepted, unless the room says otherwise. */
export const DESK_MAX_REQUESTS = 8;
const PART_CHARS = 3000, MAX_PARTS = 12, MAX_SDP_CHARS = PART_CHARS * MAX_PARTS;
const SEND_DEADLINE_MS = 8000, SEND_RETRY_MS = 60, GATHER_MS = 3000, ANSWER_WAIT_MS = 30_000, MAX_LINK_TRIES = 3, RETRY_LINK_MS = 2500;
const SESSION = /^[A-Za-z0-9_-]{8,32}$/u;

export type DeskSourceKind = 'camera' | 'display' | 'file';
const KINDS: readonly DeskSourceKind[] = ['camera', 'display', 'file'];
export const deskKindWords = (kind: DeskSourceKind) => kind === 'camera' ? 'camera' : kind === 'file' ? 'video file' : 'tab or screen';

export type GuestPhase = 'idle' | 'opening' | 'asking' | 'desk' | 'air';
export type GuestState = {
  phase: GuestPhase;
  kind?: DeskSourceKind;
  /** True while the host has asked to be sent the picture: looking at it, or on air. */
  sending: boolean;
  /** True once the link to the host is up. */
  connected: boolean;
  /** Why a request ended or could not start, in words for the person, or ''. */
  problem: string;
};
export type DeskRequest = {
  peer: string;
  kind: DeskSourceKind;
  state: 'asking' | 'ready';
  connected: boolean;
  /** The host has asked for this picture to look at it. */
  cued: boolean;
  onAir: boolean;
};

type Connection = Pick<RTCPeerConnection, 'addTrack' | 'createOffer' | 'createAnswer' | 'setLocalDescription' | 'setRemoteDescription' | 'close' | 'addEventListener' | 'removeEventListener' | 'getSenders'> & {localDescription: RTCSessionDescription | null; iceGatheringState: string; connectionState: string};
export type DeskDeps = {
  selfId: () => string;
  /** True on the device that owns the room. */
  isHost: () => boolean;
  /** The host's id as this device sees it, or undefined while the host is not reachable. */
  host: () => string | undefined;
  /** People this device can exchange room messages with now. */
  peers: () => string[];
  /** One room message of at most 4,096 bytes. False when it could not be queued just now. */
  send: (peer: string, raw: string) => boolean;
  iceServers: () => RTCIceServer[];
  changed: () => void;
  /** Host: a guest's picture and sound arrived, or with null went away. */
  stream?: (peer: string, stream: MediaStream | null) => void;
  /** Host: the source that was on air has gone. */
  lost?: (peer: string) => void;
  /** Guest: this device went on air, or came off. */
  air?: (on: boolean, kind: DeskSourceKind) => void;
  maxRequests?: () => number;
  connection?: (configuration: RTCConfiguration) => Connection;
  session?: () => string;
  setTimer?: (task: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  now?: () => number;
};

type Link = {pc: Connection; id: string; connected: boolean; stop: () => void; answerTimer?: unknown};
type Incoming = {id: string; kind: 'offer' | 'answer'; parts: string[]; total: number};
type Held = {session: string; kind: DeskSourceKind; browserTab: boolean; state: 'asking' | 'ready'; cued: boolean; onAir: boolean; link?: Link; stream?: MediaStream; incoming?: Incoming; seenOffers: string[]};
type Outgoing = {raw: string; deadline: number; current: () => boolean};

const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const stopTracks = (stream?: MediaStream) => { for (const track of stream?.getTracks() ?? []) try { track.stop(); } catch { /* Already stopped. */ } };

export function createDeskRoom(deps: DeskDeps) {
  const set = deps.setTimer ?? ((task, ms) => setTimeout(task, ms)), clear = deps.clearTimer ?? (timer => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const now = deps.now ?? (() => performance.now());
  const newSession = deps.session ?? (() => { const bytes = crypto.getRandomValues(new Uint8Array(12)); let s = ''; for (const b of bytes) s += b.toString(16).padStart(2, '0'); return s; });
  const connection = deps.connection ?? ((configuration: RTCConfiguration) => new RTCPeerConnection(configuration) as unknown as Connection);
  const changed = () => { try { deps.changed(); } catch { /* The page is an observer. */ } };
  const ready = (peer: string) => { try { return deps.peers().includes(peer); } catch { return false; } };
  const limit = () => { let n = DESK_MAX_REQUESTS; try { n = deps.maxRequests?.() ?? n; } catch { /* Keep the default. */ } return Number.isInteger(n) && n > 0 ? Math.min(n, 64) : DESK_MAX_REQUESTS; };

  let session = newSession(), generation = 0;
  // Host: the open requests, by the guest's id.
  const held = new Map<string, Held>();
  // Guest: this device's one request.
  let phase: GuestPhase = 'idle', kind: DeskSourceKind | undefined, mine: MediaStream | undefined, sending = false, problem = '';
  let hostPeer: string | undefined, hostSession: string | undefined, link: Link | undefined, tries = 0, retryTimer: unknown, incoming: Incoming | undefined, unwatch: (() => void) | undefined;

  const outgoing = new Map<string, {queue: Outgoing[]; timer?: unknown}>();
  function post(peer: string, message: Record<string, unknown>, current: () => boolean = () => true) {
    let raw: string;
    try { raw = JSON.stringify({type: DESK_TYPE, ...message}); } catch { return; }
    if (raw.length > 4000) return;
    let lane = outgoing.get(peer);
    if (!lane) { lane = {queue: []}; outgoing.set(peer, lane); }
    if (lane.queue.length >= 64) return;
    lane.queue.push({raw, deadline: now() + SEND_DEADLINE_MS, current});
    pump(peer);
  }
  function pump(peer: string) {
    const lane = outgoing.get(peer);
    if (!lane || lane.timer !== undefined) return;
    while (lane.queue.length) {
      const next = lane.queue[0];
      let live = false; try { live = next.current() && ready(peer) && now() < next.deadline; } catch { live = false; }
      if (!live) { lane.queue.shift(); continue; }
      let sent = false; try { sent = deps.send(peer, next.raw) === true; } catch { sent = false; }
      if (!sent) { lane.timer = set(() => { lane.timer = undefined; pump(peer); }, SEND_RETRY_MS); return; }
      lane.queue.shift();
    }
    outgoing.delete(peer);
  }
  function dropLane(peer: string) { const lane = outgoing.get(peer); if (lane?.timer !== undefined) clear(lane.timer); outgoing.delete(peer); }

  /** The whole description, once the browser has finished finding routes or has had long enough. */
  function gathered(pc: Connection, current: () => boolean): Promise<string | undefined> {
    return new Promise(resolve => {
      let timer: unknown;
      const done = () => { pc.removeEventListener('icegatheringstatechange', check); if (timer !== undefined) clear(timer); resolve(current() ? pc.localDescription?.sdp : undefined); };
      const check = () => { if (pc.iceGatheringState === 'complete') done(); };
      if (pc.iceGatheringState === 'complete') { resolve(current() ? pc.localDescription?.sdp : undefined); return; }
      pc.addEventListener('icegatheringstatechange', check);
      timer = set(() => { timer = undefined; done(); }, GATHER_MS);
    });
  }
  function sendDescription(peer: string, to: string, id: string, which: 'offer' | 'answer', sdp: string, current: () => boolean) {
    if (!sdp || sdp.length > MAX_SDP_CHARS) return false;
    const total = Math.ceil(sdp.length / PART_CHARS);
    for (let part = 0; part < total; part++) post(peer, {op: 'sdp', from: session, to, kind: which, id, part, total, data: sdp.slice(part * PART_CHARS, (part + 1) * PART_CHARS)}, current);
    return true;
  }
  /** Collects the parts of one description. Returns it whole when the last part arrives. */
  function collect(slot: {incoming?: Incoming}, m: Record<string, unknown>, expected: 'offer' | 'answer'): {id: string; sdp: string} | undefined {
    if (m.kind !== expected || !text(m.id, 32) || !SESSION.test(m.id) || !Number.isInteger(m.part) || !Number.isInteger(m.total) ||
        (m.total as number) < 1 || (m.total as number) > MAX_PARTS || (m.part as number) < 0 || (m.part as number) >= (m.total as number) || !text(m.data, PART_CHARS)) return undefined;
    if (!slot.incoming || slot.incoming.id !== m.id) { if (m.part !== 0) return undefined; slot.incoming = {id: m.id, kind: expected, parts: [], total: m.total as number}; }
    const pending = slot.incoming;
    if (pending.total !== m.total || pending.parts.length !== m.part) { slot.incoming = undefined; return undefined; }
    pending.parts.push(m.data);
    if (pending.parts.length < pending.total) return undefined;
    slot.incoming = undefined;
    return {id: pending.id, sdp: pending.parts.join('')};
  }
  function closeLinkOf(target: {link?: Link}) {
    const old = target.link;
    if (!old) return;
    target.link = undefined;
    if (old.answerTimer !== undefined) clear(old.answerTimer);
    old.stop();
    try { old.pc.close(); } catch { /* Already closed. */ }
  }

  // ---- The guest's side ----

  const guestSlot = {get incoming() { return incoming; }, set incoming(value: Incoming | undefined) { incoming = value; }};
  const guestLink = {get link() { return link; }, set link(value: Link | undefined) { link = value; }};
  function applySending() { for (const track of mine?.getTracks() ?? []) track.enabled = sending; }
  function endGuest(reason = '', tell = true) {
    const was = phase, peer = hostPeer, onAir = phase === 'air', had = kind;
    generation++;
    if (retryTimer !== undefined) { clear(retryTimer); retryTimer = undefined; }
    closeLinkOf(guestLink);
    unwatch?.(); unwatch = undefined;
    stopTracks(mine); mine = undefined;
    if (tell && peer && (was === 'asking' || was === 'desk' || was === 'air')) post(peer, {op: 'undo', from: session});
    phase = 'idle'; kind = undefined; sending = false; hostPeer = undefined; hostSession = undefined; incoming = undefined; tries = 0; problem = reason;
    if (onAir && had) try { deps.air?.(false, had); } catch { /* The page is an observer. */ }
    changed();
  }
  function watchMine(stream: MediaStream, which: DeskSourceKind) {
    const ended = () => { if (mine === stream) endGuest(`Your ${deskKindWords(which)} stopped, so your request ended.`); };
    const tracks = stream.getVideoTracks();
    for (const track of tracks) track.addEventListener?.('ended', ended, {once: true});
    unwatch = () => { for (const track of tracks) track.removeEventListener?.('ended', ended); };
  }
  function sendAsk() {
    const peer = hostPeer;
    if (!peer || !kind || !mine || phase === 'idle' || phase === 'opening') return;
    const from = session, which = kind;
    // The host receives WebRTC tracks and cannot inspect the original display surface.
    const browserTab = which === 'display' && hostMonitorSupported(mine);
    post(peer, {op: 'ask', from, kind: which, ...(browserTab ? {browserTab: true} : {})},
      () => session === from && hostPeer === peer && phase !== 'idle');
  }
  async function offer() {
    const peer = hostPeer, to = hostSession, stream = mine, mineNow = generation;
    if (!peer || !to || !stream || link || (phase !== 'desk' && phase !== 'air') || !ready(peer)) return;
    tries++;
    let pc: Connection;
    try {
      pc = connection({iceServers: deps.iceServers(), bundlePolicy: 'max-bundle'});
      for (const track of stream.getTracks()) {
        const sender = pc.addTrack(track, stream);
        // The host's encoder is given one picture size, so trade smoothness for size when the link is short.
        if (track.kind === 'video') try { const p = sender.getParameters?.(); if (p) { p.degradationPreference = 'maintain-resolution'; void sender.setParameters(p).catch(() => {}); } } catch { /* Optional. */ }
      }
    } catch { fail(); return; }
    const made: Link = {pc, id: newSession(), connected: false, stop: () => {}};
    const current = () => link === made && generation === mineNow;
    const state = () => {
      if (!current()) return;
      const s = pc.connectionState;
      if (s === 'connected') { made.connected = true; tries = 0; if (made.answerTimer !== undefined) { clear(made.answerTimer); made.answerTimer = undefined; } changed(); }
      else if (s === 'failed' || s === 'closed') { closeLinkOf(guestLink); fail(); }
      else if (s === 'disconnected') { made.connected = false; changed(); }
    };
    pc.addEventListener('connectionstatechange', state);
    made.stop = () => pc.removeEventListener('connectionstatechange', state);
    link = made;
    try {
      await pc.setLocalDescription(await pc.createOffer());
      const sdp = await gathered(pc, current);
      if (!current()) return;
      if (!sdp || !sendDescription(peer, to, made.id, 'offer', sdp, current)) throw Error('No description');
      made.answerTimer = set(() => { made.answerTimer = undefined; if (current() && !made.connected) { closeLinkOf(guestLink); fail(); } }, ANSWER_WAIT_MS);
    } catch { if (current()) { closeLinkOf(guestLink); fail(); } }
  }
  function fail() {
    if (phase !== 'desk' && phase !== 'air') return;
    if (tries >= MAX_LINK_TRIES) { endGuest('Your picture could not reach the host, so your request ended. Ask again to retry.'); return; }
    changed();
    if (retryTimer === undefined) retryTimer = set(() => { retryTimer = undefined; void offer(); }, RETRY_LINK_MS);
  }

  // ---- The host's side ----

  function forget(peer: string, lost = true) {
    const request = held.get(peer);
    if (!request) return;
    held.delete(peer);
    closeLinkOf(request);
    const wasOnAir = request.onAir, had = request.stream;
    request.stream = undefined;
    if (had) try { deps.stream?.(peer, null); } catch { /* The page is an observer. */ }
    if (wasOnAir && lost) try { deps.lost?.(peer); } catch { /* The page is an observer. */ }
  }
  function tellAirAndCue(peer: string, request: Held) {
    tell(peer, request, {op: 'air', on: request.onAir});
    tell(peer, request, {op: 'cue', send: request.cued || request.onAir});
  }
  function retireHostLink(peer: string, request: Held) {
    closeLinkOf(request);
    const had = request.stream, wasOnAir = request.onAir;
    request.stream = undefined;
    request.onAir = false;
    if (wasOnAir) {
      // Tell the guest before repainting the desk. A source switch can defer that repaint.
      tellAirAndCue(peer, request);
      try { deps.lost?.(peer); } catch { /* The page is an observer. */ }
    }
    if (had) try { deps.stream?.(peer, null); } catch { /* The page is an observer. */ }
  }
  async function answer(peer: string, request: Held, id: string, sdp: string) {
    // The guest can notice a failure and retry before the host's original link reports it.
    retireHostLink(peer, request);
    if (held.get(peer) !== request) return;
    let pc: Connection;
    try { pc = connection({iceServers: deps.iceServers(), bundlePolicy: 'max-bundle'}); } catch { return; }
    const made: Link = {pc, id, connected: false, stop: () => {}};
    const current = () => held.get(peer) === request && request.link === made;
    const state = () => {
      if (!current()) return;
      const s = pc.connectionState;
      if (s === 'connected') { made.connected = true; changed(); }
      else if (s === 'failed' || s === 'closed' || s === 'disconnected') {
        made.connected = false;
        if (s !== 'disconnected') {
          // The guest tries again; until then there is no picture, and a source on air has gone.
          retireHostLink(peer, request);
        }
        changed();
      }
    };
    const track = (event: Event) => {
      if (!current()) return;
      const e = event as RTCTrackEvent, stream = e.streams?.[0] ?? (e.track ? new MediaStream([e.track]) : undefined);
      if (!stream || request.stream === stream) return;
      request.stream = stream;
      try { deps.stream?.(peer, stream); } catch { /* The page is an observer. */ }
      changed();
    };
    pc.addEventListener('connectionstatechange', state);
    pc.addEventListener('track', track);
    made.stop = () => { pc.removeEventListener('connectionstatechange', state); pc.removeEventListener('track', track); };
    request.link = made;
    try {
      await pc.setRemoteDescription({type: 'offer', sdp});
      if (!current()) return;
      await pc.setLocalDescription(await pc.createAnswer());
      const local = await gathered(pc, current);
      if (!current()) return;
      // A failed media link can coincide with a chat interruption. Reassert the host's state on the new link.
      tellAirAndCue(peer, request);
      if (!local || !sendDescription(peer, request.session, id, 'answer', local, current)) throw Error('No description');
    } catch { if (current()) { retireHostLink(peer, request); changed(); } }
  }
  const tell = (peer: string, request: Held, message: Record<string, unknown>) => post(peer, {...message, from: session, to: request.session}, () => held.get(peer) === request);

  return {
    // ---- Guest ----
    guest(): GuestState { return {phase, ...(kind ? {kind} : {}), sending, connected: link?.connected === true, problem}; },
    /**
     * Ask the host to stream this device's camera, tab or file. `open` must follow a press, so the browser shows its
     * prompt. The request then stays open until `undo`.
     */
    async ask(which: DeskSourceKind, open: () => Promise<MediaStream>) {
      if (deps.isHost() || phase !== 'idle') return;
      const peer = deps.host();
      if (!peer || !ready(peer)) { problem = 'The host is not connected just now. Try again in a moment.'; changed(); return; }
      const turn = ++generation;
      phase = 'opening'; kind = which; problem = ''; changed();
      let stream: MediaStream;
      try { stream = await open(); }
      catch (error) {
        if (generation !== turn) return;
        const name = (error as {name?: string} | null)?.name, cancelled = name === 'AbortError' || name === 'NotAllowedError' || (error instanceof Error && error.message === 'No file was chosen.');
        phase = 'idle'; kind = undefined; problem = cancelled && which !== 'camera' ? '' : error instanceof Error && error.message ? error.message : `Your ${deskKindWords(which)} could not be started.`;
        changed(); return;
      }
      if (generation !== turn) { stopTracks(stream); return; }
      if (stream.getVideoTracks()[0]?.readyState !== 'live' || deps.host() !== peer || !ready(peer)) {
        stopTracks(stream); phase = 'idle'; kind = undefined; problem = `Your ${deskKindWords(which)} could not be started.`; changed(); return;
      }
      session = newSession();
      mine = stream; sending = false; applySending(); watchMine(stream, which);
      hostPeer = peer; hostSession = undefined; phase = 'asking'; tries = 0;
      sendAsk(); changed();
    },
    /** Take the request back. The camera, tab or file is let go. */
    undo() { if (phase !== 'idle') { if (phase === 'opening') { generation++; phase = 'idle'; kind = undefined; changed(); } else endGuest(); } },
    /** Swap the picture being offered for another of the same kind, as when a phone flips its camera. */
    async swap(open: () => Promise<MediaStream>) {
      if ((phase !== 'asking' && phase !== 'desk' && phase !== 'air') || kind !== 'camera' || !mine) return false;
      const turn = generation, old = mine, which = kind;
      // A phone cannot open two cameras at once.
      unwatch?.(); unwatch = undefined; stopTracks(old);
      let next: MediaStream;
      try { next = await open(); } catch { if (generation === turn) endGuest('The other camera could not be started, so your request ended.'); return false; }
      if (generation !== turn || mine !== old) { stopTracks(next); return false; }
      mine = next; applySending(); watchMine(next, which);
      const senders = link?.pc.getSenders?.() ?? [];
      try {
        await Promise.all(senders.map(sender => { const kindOf = sender.track?.kind; const track = kindOf ? next.getTracks().find(t => t.kind === kindOf) : undefined; return track ? sender.replaceTrack(track) : undefined; }));
      } catch { if (generation === turn) endGuest('The other camera could not be sent, so your request ended.'); return false; }
      changed(); return true;
    },
    /** The stream this device is offering, for its own small preview. */
    offering(): MediaStream | undefined { return mine; },

    // ---- Host ----
    requests(): DeskRequest[] { return [...held].map(([peer, r]) => ({peer, kind: r.kind, state: r.state, connected: r.link?.connected === true && !!r.stream, cued: r.cued, onAir: r.onAir})); },
    accept(peer: string) {
      const request = held.get(peer);
      if (!deps.isHost() || !request || request.state !== 'asking') return;
      request.state = 'ready';
      tell(peer, request, {op: 'accept'}); changed();
    },
    /** Not now, or take an accepted source off the desk. */
    decline(peer: string) {
      const request = held.get(peer);
      if (!deps.isHost() || !request) return;
      post(peer, {op: 'drop', from: session, to: request.session,
        reason: request.state === 'asking' ? 'declined' : 'removed'});
      forget(peer); changed();
    },
    /** Ask one accepted guest for their picture, to look at it; everyone else who is not on air stops sending. */
    cue(peer: string | undefined) {
      if (!deps.isHost()) return;
      for (const [id, request] of held) {
        const want = id === peer && request.state === 'ready';
        if (request.cued === want) continue;
        request.cued = want;
        if (request.state === 'ready') tell(id, request, {op: 'cue', send: want || request.onAir});
      }
      changed();
    },
    /** Mark one accepted guest as on air, or with undefined nobody. Returns that guest's stream when it is live. */
    air(peer: string | undefined): MediaStream | undefined {
      if (!deps.isHost()) return undefined;
      const target = peer ? held.get(peer) : undefined;
      const stream = target?.state === 'ready' && target.stream?.getVideoTracks().some(track => track.readyState === 'live') ? target.stream : undefined;
      for (const [id, request] of held) {
        const want = !!stream && id === peer;
        if (request.onAir === want) continue;
        request.onAir = want;
        tell(id, request, {op: 'air', on: want});
        if (!want && !request.cued) tell(id, request, {op: 'cue', send: false});
      }
      changed();
      return stream;
    },
    streamOf(peer: string): MediaStream | undefined { return held.get(peer)?.stream; },
    /** Hosted transcription accepts an on-air camera, file, or display explicitly identified as a browser tab. */
    allowsHostedTranscription(peer: string): boolean {
      const request = held.get(peer);
      return !!request?.onAir && (request.kind !== 'display' || request.browserTab);
    },
    /** True when this stream is a guest's, as received on this device. */
    shares(stream: MediaStream | undefined): boolean { return !!stream && [...held.values()].some(request => request.stream === stream); },

    // ---- Both ----
    peerReady(peer: string) { if (!deps.isHost() && peer === hostPeer) { sendAsk(); if ((phase === 'desk' || phase === 'air') && !link) void offer(); } },
    peerGone(peer: string) {
      dropLane(peer);
      if (held.has(peer)) { forget(peer); changed(); }
      if (peer === hostPeer && phase !== 'idle') endGuest('The host left, so your request ended.', false);
    },
    /** True when the message was a desk message, whether or not it was acted on. */
    receive(peer: string, raw: string): boolean {
      if (typeof raw !== 'string' || !raw.startsWith('{"type":"' + DESK_TYPE + '"')) return false;
      let m: Record<string, unknown>;
      try { m = JSON.parse(raw); } catch { return true; }
      if (!m || m.type !== DESK_TYPE || !text(m.from, 32) || !SESSION.test(m.from) || peer === deps.selfId()) return true;
      const from = m.from;
      if (deps.isHost()) {
        let request = held.get(peer);
        if (m.op === 'ask') {
          if (!KINDS.includes(m.kind as DeskSourceKind)) return true;
          if (request && request.session === from) return true;
          if (request) forget(peer);
          if (held.size >= limit()) { post(peer, {op: 'drop', from: session, to: from, reason: 'full'}); changed(); return true; }
          held.set(peer, {session: from, kind: m.kind as DeskSourceKind, browserTab: m.kind === 'display' && m.browserTab === true,
            state: 'asking', cued: false, onAir: false, seenOffers: []});
          changed(); return true;
        }
        if (!request || request.session !== from) return true;
        if (m.op === 'undo') { forget(peer); changed(); return true; }
        if (m.op === 'sdp' && m.to === session && request.state === 'ready') {
          const whole = collect(request, m, 'offer');
          if (whole && !request.seenOffers.includes(whole.id)) {
            request.seenOffers.push(whole.id); if (request.seenOffers.length > 16) request.seenOffers.shift();
            void answer(peer, request, whole.id, whole.sdp);
          }
        }
        return true;
      }
      // A guest listens only to the host it asked, about the request it has open.
      if (peer !== hostPeer || m.to !== session || phase === 'idle' || phase === 'opening') return true;
      if (hostSession && hostSession !== from) return true;
      if (m.op === 'accept') { if (phase === 'asking') { hostSession = from; phase = 'desk'; changed(); void offer(); } return true; }
      if (m.op === 'drop') {
        endGuest(m.reason === 'full' ? 'The host’s desk is full just now. Try again later.' : m.reason === 'removed' ? 'The host took your source off the desk.' : 'The host did not take up your request this time.', false);
        return true;
      }
      if (!hostSession) return true;
      if (m.op === 'cue') { if (typeof m.send === 'boolean' && (phase === 'desk' || phase === 'air')) { sending = m.send || phase === 'air'; applySending(); changed(); } return true; }
      if (m.op === 'air') {
        if (typeof m.on !== 'boolean' || (phase !== 'desk' && phase !== 'air') || !kind) return true;
        const was = phase === 'air';
        phase = m.on ? 'air' : 'desk';
        if (m.on) { sending = true; applySending(); }
        if (was !== m.on) try { deps.air?.(m.on, kind); } catch { /* The page is an observer. */ }
        changed(); return true;
      }
      if (m.op === 'sdp') {
        const whole = collect(guestSlot, m, 'answer'), current = link;
        if (whole && current && current.id === whole.id) void current.pc.setRemoteDescription({type: 'answer', sdp: whole.sdp}).catch(() => { if (link === current) { closeLinkOf(guestLink); fail(); } });
      }
      return true;
    },
    /** The room's links were torn down, or the room was left: every request ends here and nothing is kept. */
    reset(explain = false) {
      const had = phase !== 'idle';
      endGuest('', false);
      for (const peer of [...held.keys()]) forget(peer, false);
      for (const peer of [...outgoing.keys()]) dropLane(peer);
      session = newSession();
      problem = explain && had ? 'The room connection was interrupted, so your request ended. Ask again when you are back.' : '';
      changed();
    },
  };
}
export type DeskRoom = ReturnType<typeof createDeskRoom>;
