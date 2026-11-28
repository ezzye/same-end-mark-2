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
  failed: 'Could not turn notifications on. Try again.',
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
      const before = await worker.pushManager.getSubscription();
      // A subscription made for an earlier signing key cannot be used with this one.
      if (before && !addressOf(before, key)) await before.unsubscribe();
      return addressOf(await worker.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:unb64(key) as BufferSource}), key);
    },
    async unsubscribe() { await (await (await registration())?.pushManager.getSubscription())?.unsubscribe(); },
  };
}

type Saved = {on:boolean; told:Record<string,string>};
/** A live room from an owner this person follows, whose owner proved who they are. */
export type TellRoom = {key:string; seal:string; roomId:string; handle?:string};
type Storage = Pick<globalThis.Storage,'getItem'|'setItem'>;
const STATE = 'same-end-tell', ROOMS = 'same-end-told-rooms';
const AGAIN_MS = 12 * 60 * 60 * 1000, RETRY_MS = 60_000;

function stored<T>(storage:Storage|null|undefined, name:string, fallback:T):T {
  try { const value = JSON.parse(storage?.getItem(name) ?? 'null'); return value && typeof value === 'object' ? value as T : fallback; } catch { return fallback; }
}
function store(storage:Storage|null|undefined, name:string, value:unknown) {
  try { storage?.setItem(name, JSON.stringify(value)); } catch { /* It lasts for this visit. */ }
}
function localStore():Storage|null { try { return globalThis.localStorage; } catch { return null; } }

/** The follower's side: the switch under People, and handing the address to each owner. */
export function createTellMe(options:{
  key():string|undefined;
  person():Promise<Person>;
  request(body:object):Promise<unknown>;
  following(key:string):boolean;
  section:HTMLElement; button:HTMLButtonElement; status:HTMLElement;
  push?:PushBrowser; storage?:Storage|null; now?:()=>number;
}) {
  const {section, button, status} = options;
  const push = options.push ?? browserPush(), storage = options.storage === undefined ? localStore() : options.storage, now = options.now ?? Date.now;
  const tried = new Map<string,number>();
  let state:Saved = {on:false, told:{}};
  let working = Promise.resolve();
  const read = () => {
    const saved = stored<Partial<Saved>>(storage, STATE, {});
    state = {on:saved.on === true, told:saved.told && typeof saved.told === 'object' ? {...saved.told} : {}};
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
    button.disabled = true;
    // Asking for permission has to start in the press itself.
    const asked = state.on ? push.unsubscribe().then(() => undefined) : push.subscribe(key);
    return working = working.then(async () => {
      read();
      try {
        const address = await asked;
        state = {on:!!address, told:{}};
        write();
        draw(address || state.on ? undefined : push.permission() === 'denied' ? tellCopy.blocked : undefined);
      } catch { draw(tellCopy.failed); }
      finally { button.disabled = false; }
    });
  };

  async function give(rooms:readonly TellRoom[]) {
    const key = options.key();
    read();
    if (!key || !state.on || !push.supported()) return;
    let address = await push.current(key);
    // Someone unfollowed or blocked still holds the old address, so it is replaced. The others get the new one below.
    const dropped = Object.keys(state.told).some(owner => !options.following(owner));
    if (dropped || (!address && push.permission() === 'granted')) {
      if (dropped) await push.unsubscribe();
      address = await push.subscribe(key);
      state.told = {};
      write();
    }
    if (!address) return;
    const person = await options.person(), time = now();
    for (const room of rooms) {
      if (state.told[room.key] === mark(address) || !options.following(room.key) || time - (tried.get(room.key) ?? -RETRY_MS) < RETRY_MS) continue;
      tried.set(room.key, time);
      const note = await sealTell(person, room, time, address);
      if (!note) continue;
      try {
        await options.request({action:'tell', roomId:room.roomId, ...note, ...(room.handle ? {handle:room.handle} : {})});
        state.told[room.key] = mark(address);
        write();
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
  setPush(key:unknown, at:number, address?:PushAddress):Promise<boolean>;
};

/** The owner's side: collecting followers' addresses and telling them when a room starts. */
export function createTellFollowers(options:{
  person():Promise<Person>;
  follows:Followers;
  request(body:object):Promise<unknown>;
  title():string;
  storage?:Storage|null; now?:()=>number;
}) {
  const storage = options.storage === undefined ? localStore() : options.storage, now = options.now ?? Date.now;
  let announcing:string|undefined;
  return {
    /** Fetches the sealed notes waiting on this room and keeps the address of each one that is from a follower. */
    async collect(host:Host) {
      const reply = await options.request({...host, action:'tells'}) as {tells?:unknown};
      const owner = await options.person();
      for (const note of Array.isArray(reply.tells) ? reply.tells.slice(0, 24) as Partial<SealedTell>[] : []) {
        const told = await openTell(owner, note);
        if (told && told.at <= now() + 300_000) await options.follows.setPush(told.person, told.at, told.address);
      }
      // Whoever left a note was looking at this room, so it is not announced to them as news.
      const rooms = stored<Record<string,number>>(storage, ROOMS, {});
      if (rooms[host.roomId] === undefined) store(storage, ROOMS, {...rooms, [host.roomId]:now()});
    },
    /** Tells each follower who asked that this room has started. Once for a room, and again only after twelve hours. */
    async announce(host:Host) {
      const told = stored<Record<string,number>>(storage, ROOMS, {}), time = now();
      if (announcing === host.roomId || time - (told[host.roomId] ?? -AGAIN_MS) < AGAIN_MS) return;
      const followers = options.follows.list('followers').filter(person => person.push);
      if (!followers.length) return;
      announcing = host.roomId;
      try {
        const message = await roomStarted(await options.person(), host.roomId, options.title() || 'A room', time);
        if (!message) return;
        // Recorded before sending, so a reload part-way through does not tell anyone twice.
        store(storage, ROOMS, Object.fromEntries([...Object.entries(told).filter(([, at]) => time - at < 7 * 24 * 60 * 60 * 1000).slice(-40), [host.roomId, time]]));
        for (const follower of followers.slice(0, 100)) {
          const sealed = await sealPush(follower.push!, message);
          if (!sealed) continue;
          try {
            const sent = await options.request({...host, action:'notify', endpoint:follower.push!.endpoint, message:sealed}) as {gone?:boolean};
            // The push service says the address is finished: the follower turned notifications off or changed browser.
            if (sent.gone) await options.follows.setPush(follower.key, Math.max(time, follower.push!.at + 1));
          } catch (error) {
            if (/not available|sent all its notifications|Unknown directory action/.test((error as Error).message)) return;
          }
        }
      } finally { announcing = undefined; }
    },
  };
}
