import {b64, unb64} from './b64url';
import type {KnownPerson} from './follow-store';
import type {Person} from './person-store';
import {sealPush, type PushAddress} from './push-seal';
import {openTell, roomStarted, sealTell, type SealedTell} from './tell-note';

/**
 * Tell me (ADR-123): a browser notification when someone you follow starts a room.
 * A follower's browser gives each owner its notification address, sealed to that owner. The owner's browser keeps it and,
 * when the owner starts a room, encrypts a short message to each follower. The coordinator passes that on and keeps nothing.
 */
export const tellCopy = {
  turnOn: 'Tell me when someone I follow starts a room',
  turnOff: 'Stop telling me',
  on: 'On. Someone you follow can tell you once this browser has seen one of their rooms on Home.',
  off: 'This browser shows a notification when someone you follow starts a room. Nothing is sent until you turn it on.',
  blocked: 'Notifications are blocked for this site. Allow them in the browser\'s settings, then try again.',
  install: 'On iPhone and iPad, add Same End to the Home Screen first: press Share, then Add to Home Screen, and open it from there.',
  unsupported: 'This browser cannot show notifications.',
  failed: 'Could not change notifications. Try again.',
} as const;

/** The parts of the browser this needs, so a check can stand in for them. */
export type PushBrowser = {
  supported():boolean;
  /** True on an iPhone or iPad where the site has not been added to the Home Screen. */
  needsInstall():boolean;
  permission():'default'|'granted'|'denied';
  /** The address this browser is subscribed at with this key, if any. */
  current(key:string):Promise<PushAddress|undefined>;
  /** Asks for permission if needed and subscribes. Call it from a press. */
  subscribe(key:string):Promise<PushAddress|undefined>;
  unsubscribe():Promise<void>;
};

const WORKER = '/notify/sw.js';
function addressOf(subscription:PushSubscription|null|undefined, key:string):PushAddress|undefined {
  if (!subscription) return;
  const used = subscription.options?.applicationServerKey;
  if (used && b64(new Uint8Array(used)) !== key) return;
  const {endpoint, keys} = subscription.toJSON();
  return endpoint && keys?.p256dh && keys.auth ? {endpoint, p256dh:keys.p256dh, auth:keys.auth} : undefined;
}
export function browserPush():PushBrowser {
  const registration = () => navigator.serviceWorker.getRegistration(WORKER);
  return {
    supported: () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis,
    needsInstall: () => typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
      !('PushManager' in globalThis),
    permission: () => Notification.permission,
    async current(key) { return addressOf(await (await registration())?.pushManager.getSubscription(), key); },
    async subscribe(key) {
      if (await Notification.requestPermission() !== 'granted') return;
      const worker = await navigator.serviceWorker.register(WORKER);
      if (!worker.active) {
        const installing = worker.installing ?? worker.waiting;
        if (!installing) throw Error('Notification worker unavailable');
        await new Promise<void>((resolve,reject) => {
          const changed = () => {
            if (installing.state === 'activated') { installing.removeEventListener('statechange',changed); resolve(); }
            else if (installing.state === 'redundant') { installing.removeEventListener('statechange',changed); reject(Error('Notification worker failed')); }
          };
          installing.addEventListener('statechange',changed);
          changed();
        });
      }
      const before = await worker.pushManager.getSubscription();
      // A subscription made for an earlier signing key cannot be used with this one.
      if (before && !addressOf(before, key) && !await before.unsubscribe()) throw Error('Could not replace subscription');
      return addressOf(await worker.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:unb64(key) as BufferSource}), key);
    },
    async unsubscribe() {
      const subscription = await (await registration())?.pushManager.getSubscription();
      if (subscription && !await subscription.unsubscribe()) throw Error('Could not unsubscribe');
    },
  };
}

type Saved = {on:boolean; told:Record<string,{auth:string; at:number}>; revision?:string};
/** A live room from an owner this person follows, whose owner proved who they are. */
export type TellRoom = {key:string; seal:string; roomId:string; handle?:string};
type Storage = Pick<globalThis.Storage,'getItem'|'setItem'>;
const STATE = 'same-end-tell';
const RETRY_MS = 60_000, REFRESH_MS = 2 * 60_000;
const SEND_WINDOW_MS = 10 * 60_000, RESTART_MS = 12 * 60 * 60_000, ROOM_RETENTION_MS = 30 * 24 * 60 * 60_000;

function stored<T>(storage:Storage|null|undefined, name:string, fallback:T):T {
  try { const value = JSON.parse(storage?.getItem(name) ?? 'null'); return value && typeof value === 'object' ? value as T : fallback; } catch { return fallback; }
}
function store(storage:Storage|null|undefined, name:string, value:unknown) {
  try { storage?.setItem(name, JSON.stringify(value)); } catch { /* It lasts for this visit. */ }
}
function localStore():Storage|null { try { return globalThis.localStorage; } catch { return null; } }
function volatileStore():Storage { const rows = new Map<string,string>(); return {getItem:key => rows.get(key) ?? null, setItem:(key,value) => { rows.set(key,value); }}; }

/** The follower's side: the switch under People, and handing the address to each owner. */
export function createTellMe(options:{
  key():string|undefined;
  person():Promise<Person>;
  request(body:object):Promise<unknown>;
  following(key:string):boolean;
  refreshFollowing?():Promise<boolean>;
  section:HTMLElement; button:HTMLButtonElement; status:HTMLElement;
  push?:PushBrowser; storage?:Storage|null; now?:()=>number;
}) {
  const {section, button, status} = options;
  const push = options.push ?? browserPush(), storage = (options.storage === undefined ? localStore() : options.storage) ?? volatileStore(), now = options.now ?? Date.now;
  const tried = new Map<string,number>();
  let state:Saved = {on:false, told:{}};
  let working = Promise.resolve();
  const read = () => {
    const saved = stored<Partial<Saved>>(storage, STATE, {});
    state = {on:saved.on === true, told:saved.told && typeof saved.told === 'object' ? {...saved.told} : {}, revision:typeof saved.revision === 'string' ? saved.revision : undefined};
  };
  const write = () => store(storage, STATE, state);
  // One address never looks like another, and nothing of it is worth hiding from this browser's own storage.
  const mark = (address:PushAddress) => address.auth;

  function draw(words?:string) {
    const key = options.key();
    section.hidden = !key;
    if (!key) return;
    const usable = push.supported();
    button.hidden = !usable;
    button.textContent = state.on ? tellCopy.turnOff : tellCopy.turnOn;
    button.setAttribute('aria-pressed', String(state.on));
    status.textContent = words ?? (!usable ? (push.needsInstall() ? tellCopy.install : tellCopy.unsupported)
      : push.permission() === 'denied' ? tellCopy.blocked : state.on ? tellCopy.on : tellCopy.off);
  }

  button.onclick = () => {
    const key = options.key();
    if (!key) return;
    read();
    button.disabled = true;
    // Asking for permission has to start in the press itself.
    const turningOff = state.on;
    const revision = b64(crypto.getRandomValues(new Uint8Array(16)));
    state = {...state, on:turningOff ? false : state.on, revision};
    write();
    if (turningOff) draw();
    const asked = turningOff ? push.unsubscribe().then(() => undefined) : push.subscribe(key);
    return working = working.then(async () => {
      read();
      try {
        const address = await asked;
        read();
        if (state.revision !== revision) {
          // Another tab turned this off while subscription was in flight.
          if (address && !state.on) await push.unsubscribe();
          return;
        }
        state = {on:!!address, told:{}, revision};
        write();
        draw(address || state.on ? undefined : push.permission() === 'denied' ? tellCopy.blocked : undefined);
      } catch {
        if (turningOff) { read(); if (state.revision === revision) { state.on = true; write(); } }
        draw(tellCopy.failed);
      }
      finally { button.disabled = false; }
    });
  };

  async function give(rooms:readonly TellRoom[]) {
    const key = options.key();
    read();
    if (!key || !state.on || !push.supported()) return;
    if (options.refreshFollowing && !await options.refreshFollowing()) return;
    let address = await push.current(key);
    read();
    if (!state.on) return;
    // Someone unfollowed or blocked still holds the old address, so it is replaced. The others get the new one below.
    const dropped = Object.keys(state.told).some(owner => !options.following(owner));
    if (dropped || (!address && push.permission() === 'granted')) {
      const revision = state.revision;
      if (dropped) await push.unsubscribe();
      read();
      if (!state.on || state.revision !== revision) return;
      address = await push.subscribe(key);
      read();
      if (!state.on) { await push.unsubscribe(); return; }
      if (state.revision !== revision) return;
      state.told = {};
      write();
    }
    if (!address) return;
    const person = await options.person(), time = now();
    for (const room of rooms) {
      if ((state.told[room.key]?.auth === mark(address) && time - state.told[room.key].at < REFRESH_MS) || !options.following(room.key) || time - (tried.get(room.key) ?? -RETRY_MS) < RETRY_MS) continue;
      tried.set(room.key, time);
      const note = await sealTell(person, room, time, address);
      read();
      if (options.refreshFollowing && !await options.refreshFollowing()) return;
      if (!note || !state.on || !options.following(room.key)) continue;
      const currentAddress = await push.current(key);
      read();
      if (!state.on || !currentAddress || currentAddress.auth !== address.auth) return;
      try {
        await options.request({action:'tell', roomId:room.roomId, ...note, ...(room.handle ? {handle:room.handle} : {})});
        read();
        if (state.on && options.following(room.key)) { state.told[room.key] = {auth:mark(address), at:time}; write(); }
      } catch { /* Tried again the next time their room is seen. */ }
    }
  }

  read();
  draw();
  return {
    /** Draws the switch again, once the coordinator has said whether it passes notifications on. */
    redraw: () => { read(); draw(); },
    /** Gives this browser's address to the owners of these rooms who do not have it yet. One run at a time. */
    seen(rooms:readonly TellRoom[]) { return working = working.then(() => give(rooms)).catch(() => {}); },
  };
}

type Host = {roomId:string; hostToken:string};
type Followers = {
  list(list:'followers'):KnownPerson[];
  load?():Promise<boolean>;
  setPush(key:unknown, at:number, address?:PushAddress):Promise<boolean>;
};

/** The owner's side: collecting followers' addresses and telling them when a room starts. */
export function createTellFollowers(options:{
  person():Promise<Person>;
  follows:Followers;
  request(body:object):Promise<unknown>;
  title():string;
  current?(host:Host):boolean;
  storage?:Storage|null; now?:()=>number;
}) {
  const storage = (options.storage === undefined ? localStore() : options.storage) ?? volatileStore(), now = options.now ?? Date.now;
  const announcing = new Set<string>();
  const current = (host:Host) => options.current?.(host) ?? true;
  type RoomRecord = {started:number; done:Record<string,boolean>; attempted?:Record<string,boolean>};
  const roomKey = 'same-end-tell-room-state-v2';
  const lastAttempt = new Map<string,number>();
  // Host tokens remain only in memory. A fresh controller or a changed token is a new session.
  const sessions = new Map<string,string>();
  function roomState(roomId:string, time:number):RoomRecord {
    const rooms = stored<Record<string,RoomRecord>>(storage, roomKey, {});
    const kept = Object.entries(rooms)
      .filter(([, row]) => row && Number.isFinite(row.started) && time - row.started < ROOM_RETENTION_MS)
      .sort((a,b) => b[1].started - a[1].started).slice(0, 39);
    const updated = Object.fromEntries(kept);
    const room = updated[roomId] ?? {started:time, done:{}};
    updated[roomId] = room;
    if (!rooms[roomId]) store(storage, roomKey, updated);
    return room;
  }
  function saveRoom(roomId:string, room:RoomRecord) {
    const rooms = stored<Record<string,RoomRecord>>(storage, roomKey, {});
    room.done = Object.fromEntries(Object.entries(room.done).slice(-256));
    if (room.attempted) room.attempted = Object.fromEntries(Object.entries(room.attempted).slice(-100));
    rooms[roomId] = room;
    store(storage, roomKey, rooms);
  }
  return {
    /** Fetch signed notes and suppress notification only for people who saw this room. */
    async collect(host:Host, active:()=>boolean = () => true) {
      const reply = await options.request({...host, action:'tells'}) as {tells?:unknown};
      if ((!active() || !current(host))) return;
      const owner = await options.person();
      for (const note of Array.isArray(reply.tells) ? reply.tells.slice(0, 24) as Partial<SealedTell>[] : []) {
        const told = await openTell(owner, note);
        if ((!active() || !current(host))) return;
        if (told && told.at <= now() + 300_000 && told.at >= now() - 7 * 24 * 60 * 60 * 1000 &&
            told.at + 300_000 >= (options.follows.list('followers').find(p => p.key === told.person)?.since ?? Infinity) &&
            await options.follows.setPush(told.person, told.at, told.address) && told.address) {
          const room = roomState(host.roomId, now());
          room.done[told.person] = true;
          saveRoom(host.roomId, room);
        }
      }
    },
    /** Record each successful recipient independently, so partial failures can be retried. */
    async announce(host:Host, active:()=>boolean = () => true) {
      if (announcing.has(host.roomId) || (!active() || !current(host))) return;
      const time = now();
      let room = roomState(host.roomId, time);
      const sessionChanged = sessions.get(host.roomId) !== host.hostToken;
      sessions.set(host.roomId, host.hostToken);
      if (sessionChanged && time - room.started >= RESTART_MS) {
        room = {started:time, done:{}, attempted:{}};
        saveRoom(host.roomId, room);
        lastAttempt.delete(host.roomId);
      }
      if (time - room.started >= SEND_WINDOW_MS || time - (lastAttempt.get(host.roomId) ?? -RETRY_MS) < RETRY_MS) return;
      lastAttempt.set(host.roomId, time);
      for (const [id, at] of lastAttempt) if (time - at > SEND_WINDOW_MS) lastAttempt.delete(id);
      announcing.add(host.roomId);
      try {
        const message = await roomStarted(await options.person(), host.roomId, options.title() || 'A room', time);
        if (!message || (!active() || !current(host))) return;
        for (const follower of options.follows.list('followers').filter(person => person.push && !room.done[person.key])) {
          if ((!active() || !current(host))) return;
          const address = follower.push;
          if (!address) continue;
          const sealed = await sealPush(address, message);
          if (!sealed || (!active() || !current(host))) continue;
          // Recheck consent after asynchronous encryption.
          if (options.follows.load && !await options.follows.load()) return;
          if (!current(host) || !active()) return;
          const latest = options.follows.list('followers').find(p => p.key === follower.key)?.push;
          if (!latest || latest.auth !== address.auth || latest.at !== address.at) continue;
          try {
            const updated = roomState(host.roomId, now());
            const attempted = updated.attempted ?? {};
            if (!attempted[follower.key] && Object.keys(attempted).length >= 100) continue;
            attempted[follower.key] = true;
            updated.attempted = attempted;
            saveRoom(host.roomId, updated);
            const sent = await options.request({...host, action:'notify', endpoint:address.endpoint, message:sealed}) as {sent?:boolean; gone?:boolean};
            if (sent.gone) await options.follows.setPush(follower.key, Math.max(time, address.at + 1));
            if (sent.sent || sent.gone) {
              const updated = roomState(host.roomId, now());
              updated.done[follower.key] = true;
              saveRoom(host.roomId, updated);
            }
          } catch (error) {
            if (/not available|sent all its notifications|Unknown directory action/.test((error as Error).message)) return;
          }
        }
      } finally { announcing.delete(host.roomId); }
    },
  };
}
