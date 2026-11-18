// A room-scoped array is shared by every transport lane. Refresh changes future
// connections and configurations used by existing connections on ICE restart.
const pools = new WeakMap<RTCIceServer[], Set<RTCPeerConnection>>();
const beforeUse = new WeakMap<RTCIceServer[], () => void>();
const preparations = new WeakMap<RTCIceServer[], () => Promise<void> | undefined>();
export function prepareIceServers(pool: RTCIceServer[]): Promise<void> | undefined { return preparations.get(pool)?.(); }
export function currentIceServers(pool: RTCIceServer[]): RTCIceServer[] { beforeUse.get(pool)?.(); return pool; }
export function createIcePool(servers: RTCIceServer[]): RTCIceServer[] { const pool = servers.slice(); pools.set(pool, new Set()); return pool; }
export function registerIcePeer(pool: RTCIceServer[], pc: RTCPeerConnection): void { pools.get(pool)?.add(pc); }
export function unregisterIcePeer(pool: RTCIceServer[], pc: RTCPeerConnection): void { pools.get(pool)?.delete(pc); }
function replace(pool: RTCIceServer[], servers: RTCIceServer[]): void {
 pool.splice(0, pool.length, ...servers);
 for (const pc of pools.get(pool) ?? []) {
  // Takes effect on the next ICE gathering; never disrupt a healthy connection.
  try { pc.setConfiguration({...pc.getConfiguration(), iceServers: pool}); } catch { /* peer may have closed */ }
 }
}
const isServer = (s: unknown): s is RTCIceServer => {
 if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
 const x = s as Record<string, unknown>, urls = typeof x.urls === 'string' ? [x.urls] : x.urls;
 return Array.isArray(urls) && urls.length > 0 && urls.length <= 8 && urls.every(u => typeof u === 'string' && u.length <= 2048 && /^(stun|stuns|turn|turns):/i.test(u)) &&
  (x.username === undefined || typeof x.username === 'string' && x.username.length <= 1024) &&
  (x.credential === undefined || typeof x.credential === 'string' && x.credential.length <= 1024);
};
const validServers = (s: unknown): s is RTCIceServer[] => Array.isArray(s) && s.length <= 16 && s.every(isServer);
export function validateWelcomeIceConfig(welcome: any) {
 if (!validServers(welcome.iceServers)) throw Error('Invalid room ICE configuration');
 const enabled = welcome.iceRefresh === true;
 if (welcome.iceRefresh !== undefined && welcome.iceRefresh !== true) throw Error('Invalid room ICE configuration');
 const count = enabled ? welcome.iceStaticCount : welcome.iceServers.length;
 if (!Number.isSafeInteger(count) || count < 0 || count > welcome.iceServers.length) throw Error('Invalid room ICE configuration');
 const expiry: number | undefined = welcome.iceExpiresAtMs;
 if (expiry !== undefined && (!enabled || !Number.isSafeInteger(expiry))) throw Error('Invalid room ICE configuration');
 if (enabled && welcome.iceServers.length > count && expiry === undefined) throw Error('Invalid room ICE configuration');
 return { enabled, count, expiry };
}
export function createRoomIceConfig(welcome: any, request: () => void, now = () => Date.now()) {
 const { enabled, count, expiry: initialExpiry } = validateWelcomeIceConfig(welcome);
 const base: RTCIceServer[] = welcome.iceServers.slice(0, count), pool = createIcePool(welcome.iceServers);
 let expiry = initialExpiry, timer: ReturnType<typeof setTimeout> | undefined, closed = false, lastRequest = -Infinity;
 let pending: Promise<void> | undefined, finishPending: (() => void) | undefined;
 const schedule = (delay: number) => { if (timer !== undefined) clearTimeout(timer); if (!closed) timer = setTimeout(tick, Math.max(1000, Math.min(delay, 2147483647))); };
 const tick = () => {
  if (closed) return;
  if (expiry !== undefined && expiry <= now()) { replace(pool, base); expiry = undefined; }
  if (expiry === undefined) preparations.get(pool)?.();
  else try { lastRequest = now(); request(); } catch { /* retry while signalling remains available */ }
  schedule(expiry === undefined ? 30000 : Math.min(30000, Math.max(1000, expiry - now())));
 };
 const expire = () => { if (expiry !== undefined && expiry <= now()) { replace(pool, base); expiry = undefined; if (enabled) schedule(1000); } };
 beforeUse.set(pool, expire); expire();
 preparations.set(pool, () => {
  expire();
  if (!enabled || closed || expiry !== undefined) return undefined;
  if (pending) return pending;
  if (now() - lastRequest < 30000) return undefined;
  let resolve!: () => void;
  const result = new Promise<void>(r => { resolve = r; }); pending = result;
  const deadline = setTimeout(() => finishPending?.(), 3000);
  finishPending = () => { if (pending !== result) return; clearTimeout(deadline); pending = undefined; finishPending = undefined; resolve(); };
  try { lastRequest = now(); request(); } catch { finishPending?.(); }
  schedule(30000); return result;
 });
 const scheduleRefresh = () => { const remaining = expiry === undefined ? 30000 : expiry - now(); schedule(expiry === undefined ? remaining : Math.max(1000, remaining * .8)); };
 if (enabled) { if (expiry === undefined) schedule(1000); else scheduleRefresh(); }
 return { pool, receive(message: any) {
  if (!enabled || !message || message.type !== 'ice-config' || !validServers(message.iceServers) || Object.keys(message).some(k => !['type','iceServers','expiresAtMs'].includes(k))) return false;
  finishPending?.();
  if (!message.iceServers.length) {
   if (message.expiresAtMs !== undefined) return false;
   if (expiry !== undefined && expiry <= now()) { replace(pool, base); expiry = undefined; }
   schedule(expiry === undefined ? 30000 : Math.min(30000, Math.max(1000, expiry - now()))); return true;
  }
  if (!Number.isSafeInteger(message.expiresAtMs) || message.expiresAtMs <= now()) return false;
  if (expiry !== undefined && message.expiresAtMs < expiry) return true;
  expiry = message.expiresAtMs; replace(pool, [...base, ...message.iceServers]); scheduleRefresh(); return true;
 }, close() { closed = true; finishPending?.(); if (timer !== undefined) clearTimeout(timer); replace(pool, base); pools.delete(pool); beforeUse.delete(pool); preparations.delete(pool); } };
}
