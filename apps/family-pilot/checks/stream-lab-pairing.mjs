import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Both pinned coordinators assign one public member ID here, after checking the room credentials.
// Transform only this process's selected test coordinator. Its token, key and session generation is unchanged.
export function bindLabMembers(source) {
  const binding = 'member={id:encode(12),role,';
  assert.equal(source.split(binding).length, 2, 'Expected one coordinator member-ID binding');
  return source.replace(binding,
    "member={id:testMode&&options.testMode===true&&isLoopback(req)?options.pairedMemberId(role,role==='host'||m.forwarding===true):encode(12),role,");
}

export async function loadPairedServer(serverUrl) {
  const { registerHooks } = await import('node:module');
  assert.equal(typeof registerHooks, 'function', 'Matched rooms require Node 22.15 or newer');
  assert.equal(serverUrl.protocol, 'file:');
  let transformed = 0;
  const hook = registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== serverUrl.href) return result;
      transformed++;
      return { ...result, source: bindLabMembers(Buffer.from(result.source).toString('utf8')) };
    },
  });
  try {
    const server = await import(serverUrl);
    assert.equal(transformed, 1, 'Selected coordinator must be loaded by the matched-room fixture');
    return server;
  } finally {
    hook.deregister();
  }
}

// Playwright serialises this function into just the local participant's main document.
export function installRoomRandom({ origin, randomSeed }) {
  if (window !== window.top || location.origin !== origin) return;
  let state = Number.parseInt(randomSeed, 16);
  let draws = 0;
  function next() {
    // Mulberry32 with one independent stream per room role.
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    draws++;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  }
  Math.random = next;
  window.__labRoomRandom = () => ({ randomSeed, draws, intact: Math.random === next });
}

// A viewer reads the same local monotonic clock as its video-frame presentation timestamps.
// Node brackets that reading relative to its first observation of a published fragment.
export async function measurePairingClock(page, publicationMs, now = () => performance.now()) {
  const probes = [];
  const limitMs = 100;
  for (let i = 0; i < 3; i++) {
    const hostSendMs = now() - publicationMs;
    let rendererMs;
    try {
      rendererMs = await page.evaluate(() => performance.now());
    } catch (error) {
      probes.push({hostSendMs, hostReceiveMs:now() - publicationMs, rendererMs:null});
      return {probes, error:'The viewer clock could not be read: ' + error.message};
    }
    const hostReceiveMs = now() - publicationMs;
    probes.push({hostSendMs, hostReceiveMs, rendererMs});
    if (![hostSendMs, hostReceiveMs, rendererMs].every(Number.isFinite) ||
        hostSendMs < 0 || hostReceiveMs < hostSendMs || rendererMs < 0) {
      return {probes, error:'Invalid monotonic timestamp in the viewer clock probe.'};
    }
    if (hostReceiveMs - hostSendMs <= limitMs) return {probes};
  }
  const times = probes.map(p => (p.hostReceiveMs - p.hostSendMs).toFixed(1)).join(', ');
  return {probes, error:`All three viewer clock round trips exceeded ${limitMs} ms (${times} ms).`};
}

export function createPairing(seed, forwardingByViewer) {
  assert(typeof seed === 'string' && /^[0-9a-f]{16}$/.test(seed) && seed !== '0000000000000000',
    'Use a nonzero 16-digit lowercase hexadecimal pair seed');
  const names = ['sharer', ...forwardingByViewer.map((_, i) => 'viewer-' + (i + 1))];
  const slots = names.map((role, index) => {
    const digest = (kind) => createHash('sha256').update('sameend-lab-' + kind + '-v1/' + seed + '/' + role).digest();
    return {
      role, memberId: digest('member').subarray(0, 12).toString('base64url'),
      randomSeed: digest('random').subarray(0, 4).toString('hex'),
      forwarding: index === 0 || forwardingByViewer[index - 1], wireRole: index === 0 ? 'host' : 'viewer',
    };
  });
  for (const key of ['memberId', 'randomSeed']) assert.equal(new Set(slots.map(s => s[key])).size, slots.length);
  let admissions = 0;
  const pages = new Map();
  return {
    admit(wireRole, forwarding) {
      const slot = slots[admissions++];
      assert(slot && slot.wireRole === wireRole && slot.forwarding === forwarding, 'Unexpected room admission');
      return slot.memberId;
    },
    async attach(page, role, base) {
      const index = names.indexOf(role);
      assert(index >= 0 && !pages.has(role), 'Unexpected participant page');
      const slot = slots[index];
      const { origin, hostname } = new URL(base);
      assert.equal(hostname, '127.0.0.1', 'Matched rooms use a loopback test server');
      const state = { page, navigations: 0, sockets: 0, welcomes: 0, verified: false };
      pages.set(role, state);
      page.on('request', req => {
        if (req.isNavigationRequest() && req.frame() === page.mainFrame()) state.navigations++;
      });
      page.on('websocket', socket => {
        state.sockets++;
        if (socket.url() !== origin.replace('http:', 'ws:') + '/signal') return;
        function receive({ payload }) {
          let frame;
          try { frame = JSON.parse(payload); } catch { return; }
          if (frame.type !== 'welcome') return;
          state.welcomes++;
          const preceding = slots.slice(0, index);
          state.verified = frame.selfId === slot.memberId && frame.role === slot.wireRole &&
            frame.participants === index + 1 && Array.isArray(frame.peers) && frame.peers.length === index &&
            preceding.every(s => frame.peers.some(p => p.id === s.memberId && p.role === s.wireRole && p.forwarding === s.forwarding));
          // Subsequent signalling can contain SDP and other private data. Only the welcome roster is needed here.
          socket.off('framereceived', receive);
        }
        socket.on('framereceived', receive);
      });
      await page.addInitScript(installRoomRandom, { origin, randomSeed: slot.randomSeed });
    },
    async receipt() {
      assert.equal(admissions, slots.length, 'Incomplete or repeated paired member admission');
      const roles = await Promise.all(slots.map(async ({ role, memberId, randomSeed, forwarding }) => {
        const s = pages.get(role);
        assert(s && s.navigations === 1 && s.sockets === 1 && s.welcomes === 1 && s.verified,
          role + ' did not retain its paired page, signalling connection and verified welcome roster');
        const rng = await s.page.evaluate(() => window.__labRoomRandom?.());
        assert(rng?.intact && rng.randomSeed === randomSeed && Number.isSafeInteger(rng.draws) && rng.draws > 0,
          role + ' did not use its assigned room RNG');
        return { role, memberId, randomSeed, forwarding, draws: rng.draws };
      }));
      return { version: 1, seed, roles };
    },
  };
}
