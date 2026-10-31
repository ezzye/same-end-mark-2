// Synthetic control failures on the actual join UI. No capture or remote requests.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import assert from 'node:assert/strict';

const bundle = await build({
  entryPoints: ['src/app.ts'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
});
const control = createControlServer({testMode: true, iceServers: []});
await new Promise((resolve) => control.server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${control.server.address().port}`;
let browser;
try {
  browser = await chromium.launch({channel: 'chrome', headless: true});
  for (const mode of ['invalid', 'rejected', 'expired', 'socket', 'timeout']) {
    const context = await browser.newContext();
    try {
      await context.route('**/app.js', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/javascript',
          body: bundle.outputFiles[0].text,
        }),
      );
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript((mode) => {
        const fetchOriginal = window.fetch.bind(window);
        const timerOriginal = window.setTimeout.bind(window);
        if (mode === 'timeout')
          window.setTimeout = (fn, delay, ...args) =>
            timerOriginal(fn, delay === 15000 ? 300 : delay, ...args);
        window.__tickets = 0;
        window.__sockets = 0;
        window.__pcs = 0;
        const PC = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends PC {
          constructor(...args) {
            super(...args);
            window.__pcs++;
          }
        };
        window.fetch = (url, init) => {
          if (String(url) === '/api/config')
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  testMode: false,
                  socketAuth: 'ticket',
                  signalUrl: 'wss://example.invalid',
                  signalPath: '/signal',
                  maxPeers: 8,
                }),
              ),
            );
          if (String(url) === '/api/socket-ticket') {
            window.__tickets++;
            window.__requestSignal = init.signal;
            if (mode === 'timeout')
              return Promise.resolve({ok: true, json: () => new Promise(() => {})});
            if (mode === 'socket')
              return Promise.resolve(new Response(JSON.stringify({ticket: 'synthetic'})));
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  error: mode === 'expired' ? 'Invitation expired' : 'Room invitation rejected',
                }),
                {status: 403},
              ),
            );
          }
          return fetchOriginal(url, init);
        };
        window.WebSocket = class {
          constructor() {
            window.__sockets++;
            this.readyState = 0;
            timerOriginal(() => this.onerror?.(new Event('error')), 0);
          }
          close() {
            this.readyState = 3;
          }
        };
      }, mode);
      await page.goto(base + '/');
      await page.waitForFunction(() => !document.querySelector('#join').disabled);
      const invite =
        mode === 'invalid'
          ? `${base}/#room=missing`
          : `${base}/#room=test&join=${'A'.repeat(43)}&source=${'B'.repeat(43)}`;
      await page.fill('#invite-input', invite);
      await page.click('#join');
      await page.waitForFunction(
        () =>
          !document.querySelector('#join').disabled &&
          document.querySelector('#message').classList.contains('error'),
        null,
        {timeout: 5000},
      );
      const state = await page.evaluate(() => ({
        message: document.querySelector('#message').textContent,
        room: document.querySelector('#room-status').textContent,
        sessionVisible: !document.querySelector('#session-panel').classList.contains('hidden'),
        tickets: window.__tickets,
        sockets: window.__sockets,
        pcs: window.__pcs,
        aborted: window.__requestSignal?.aborted ?? false,
      }));
      const expected = {
        invalid: /invitation.*incomplete/i,
        rejected: /room invitation rejected/i,
        expired: /invitation expired/i,
        socket: /cannot reach the private room coordinator/i,
        timeout: /timed out/i,
      };
      assert.match(state.message, expected[mode]);
      assert.doesNotMatch(state.message, /screen sharing ended|capture ended/i);
      assert.equal(state.room, 'No room joined');
      assert.equal(state.sessionVisible, false);
      assert.equal(state.pcs, 0);
      assert.equal(state.tickets, mode === 'invalid' ? 0 : 1);
      assert.equal(state.sockets, mode === 'socket' ? 1 : 0);
      if (mode === 'timeout') assert.equal(state.aborted, true);
      assert.deepEqual(errors, []);
      console.log(`${mode}: passed`);
    } finally {
      await context.close();
    }
  }
} finally {
  try {
    await browser?.close();
  } finally {
    await control.close();
  }
}
