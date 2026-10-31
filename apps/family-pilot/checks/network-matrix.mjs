// With PILOT_TEST_MODE=1, node checks/network-matrix.mjs PRIVATE_STATE_PATH
// Requires infra/network-tunnels.py to be holding both reverse tunnels.
import {readFile, writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';

const state = JSON.parse(await readFile(process.argv[2], 'utf8'));
assert.equal(state.nodes.length, 2);
const localAddress = (await (await fetch('https://checkip.amazonaws.com')).text()).trim();
const sshArgs = (n) => [
  '-i',
  state.key,
  '-o',
  'BatchMode=yes',
  '-o',
  'ConnectTimeout=10',
  '-o',
  'StrictHostKeyChecking=accept-new',
  '-o',
  `UserKnownHostsFile=${process.argv[2].replace(/\/[^/]*$/, '')}/known_hosts`,
  '-o',
  'LogLevel=ERROR',
  `ubuntu@${n.public_ip}`,
];
const observed = await Promise.all(
  state.nodes.map(
    (n) =>
      new Promise((resolve, reject) => {
        const child = spawn(
          'ssh',
          [...sshArgs(n), 'curl -fsS --max-time 10 https://checkip.amazonaws.com'],
          {stdio: ['ignore', 'pipe', 'ignore']},
        );
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.on('error', () => reject(new Error('Address check failed.')));
        child.on('close', (code) =>
          code === 0 ? resolve(output.trim()) : reject(new Error('Address check failed.')),
        );
      }),
  ),
);
const differentPublicAddresses =
  new Set([localAddress, ...observed]).size === 3 &&
  observed.every((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x));
const differentCloudRegions = new Set(state.nodes.map((n) => n.region)).size === 2;
assert(
  differentPublicAddresses && differentCloudRegions,
  'Expected three distinct public addresses and two cloud regions.',
);
const siteUrl = process.env.PILOT_SITE_URL || 'http://127.0.0.1:4180/';
const site = new URL(siteUrl);
if (
  site.protocol !== 'https:' &&
  !(site.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(site.hostname))
)
  throw new Error('Test site must use HTTPS or loopback.');
const publicUi = process.env.PILOT_PUBLIC_UI === '1';
if (publicUi && (site.protocol !== 'https:' || !process.env.PILOT_CREATE_SECRET))
  throw new Error('Public UI testing requires HTTPS and a private creation key.');
const realCapture = process.env.PILOT_REAL_CAPTURE === '1',
  captureFixtureTitle = 'Same End Capture Fixture 8b74e6';
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  ...(realCapture ? {ignoreDefaultArgs: ['--mute-audio']} : {}),
  args: [
    ...(realCapture ? [`--auto-select-tab-capture-source-by-title=${captureFixtureTitle}`] : []),
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
});
const processes = [];
try {
  const context = await browser.newContext({viewport: {width: 1280, height: 800}}),
    page = await context.newPage();
  if (realCapture) {
    const fixture = await page.context().newPage();
    await fixture.setContent(
      `<!doctype html><title>${captureFixtureTitle}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle='#12372c';c.fillRect(0,0,640,360);c.fillStyle='#ffc139';c.fillRect((n*7)%580,100,60,60);c.fillStyle='white';c.font='32px sans-serif';c.fillText('Synthetic capture fixture '+n,20,290);n++},50);const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();o.frequency.value=440;g.gain.value=.2;o.connect(g).connect(a.destination);o.start();a.resume();</script>`,
    );
    if ((await fixture.title()) !== captureFixtureTitle)
      throw new Error('Capture fixture did not open.');
  }
  let unexpectedHttpRequests = 0;
  page.on('request', (request) => {
    try {
      const u = new URL(request.url());
      if (
        ['http:', 'https:'].includes(u.protocol) &&
        (u.origin !== site.origin ||
          !['/', '/app.js', '/api/config', '/api/rooms', '/api/socket-ticket'].includes(u.pathname))
      )
        unexpectedHttpRequests++;
    } catch {
      unexpectedHttpRequests++;
    }
  });
  if (publicUi && !realCapture)
    await page.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        let frame = 0;
        setInterval(() => {
          ctx.fillStyle = '#12372c';
          ctx.fillRect(0, 0, 640, 360);
          ctx.fillStyle = '#f2bc42';
          ctx.fillRect((frame++ * 7) % 580, 100, 60, 60);
        }, 50);
        const audio = new AudioContext({sampleRate: 48000}),
          osc = audio.createOscillator(),
          gain = audio.createGain(),
          dest = audio.createMediaStreamDestination();
        osc.frequency.value = 440;
        gain.gain.value = 0.2;
        osc.connect(gain);
        gain.connect(dest);
        osc.start();
        await audio.resume();
        const stream = canvas.captureStream(20);
        stream.addTrack(dest.stream.getAudioTracks()[0]);
        return stream;
      };
    });
  const hostUrl = new URL(siteUrl);
  if (publicUi)
    hostUrl.hash = new URLSearchParams({host: process.env.PILOT_CREATE_SECRET}).toString();
  await page.goto(hostUrl.href);
  await page.bringToFront();
  let inviteUrl;
  if (publicUi) {
    await page.locator('#start').click();
    await page.waitForFunction(
      () => Boolean(document.querySelector('#invite-output').value),
      null,
      {timeout: 30000},
    );
    inviteUrl = await page.locator('#invite-output').inputValue();
  } else {
    await page.waitForFunction(() => Boolean(window.sameEndPilotTest), null, {timeout: 30000});
    ({inviteUrl} = await page.evaluate(() => window.sameEndPilotTest.createAndPublish()));
  }
  const results = await Promise.all(
    state.nodes.map(
      (n) =>
        new Promise((resolve, reject) => {
          const args = [...sshArgs(n), 'node /home/ubuntu/pilot/participant.mjs'];
          const child = spawn('ssh', args, {stdio: ['pipe', 'pipe', 'ignore']});
          processes.push(child);
          let result = '';
          const lines = createInterface({input: child.stdout});
          lines.on('line', (line) => {
            if (line.startsWith('PROGRESS ')) {
              try {
                console.log(
                  JSON.stringify({region: n.region, progress: JSON.parse(line.slice(9))}),
                );
              } catch {
                child.kill();
              }
            } else {
              result += line;
              if (result.length > 100000) child.kill();
            }
          });
          child.on('error', () => reject(new Error('Browser-node connection failed.')));
          child.on('close', (code) => {
            try {
              const parsed = JSON.parse(result);
              resolve({region: n.region, ...parsed, ...(code !== 0 ? {failed: true} : {})});
            } catch {
              reject(new Error('Browser-node test failed.'));
            }
          });
          child.stdin.end(
            JSON.stringify({
              inviteUrl,
              siteUrl,
              publicUi,
              rejoin: publicUi && n.region === process.env.PILOT_REJOIN_REGION,
              durationSeconds: Number(process.env.PILOT_TEST_SECONDS || 90),
            }) + '\n',
          );
        }),
    ),
  );
  const publisher = await page.evaluate((publicUi) => {
    const s = publicUi
        ? JSON.parse(document.querySelector('#diagnostics').textContent)
        : window.sameEndPilotTest.snapshot(),
      p = s.peerStats || {};
    const valid =
      /^(new|connecting|connected|disconnected|failed|closed|other)(:(closed|duplicate control|control closed|control error|failed|offer failed|signalling failed|transfer failed|slot unavailable|unexpected ack|unexpected generation|bad frame|slot closed|object unavailable|peer timeout|other))?$/;
    return {
      joined: Boolean(s.joined),
      publisherState: s.publisherState,
      errorCount: Array.isArray(s.errors) ? s.errors.length : 0,
      peerEvents: (Array.isArray(s.peerEvents) ? s.peerEvents : []).filter(
        (x) => typeof x === 'string' && valid.test(x),
      ),
      lastControlError: s.lastControlError === 'Control request rejected' ? s.lastControlError : '',
      objectsServed: p.objectsServed || 0,
      bytesSent: p.bytesSent || 0,
      cacheBytes: p.cacheBytes || 0,
    };
  }, publicUi);
  const cleanup = {sourceStopped: false, roomLeft: false};
  if (publicUi) {
    try {
      await page.locator('#stop').click();
      await page.waitForFunction(
        () =>
          JSON.parse(document.querySelector('#diagnostics').textContent).publisherState ===
            'stopped' && document.querySelector('#cancel-action').classList.contains('hidden'),
        null,
        {timeout: 30000},
      );
      cleanup.sourceStopped = true;
      await page.locator('#leave').click();
      await page.waitForFunction(
        () =>
          document.querySelector('#room-status').textContent === 'No room joined' &&
          document.querySelector('#cancel-action').classList.contains('hidden'),
        null,
        {timeout: 30000},
      );
      cleanup.roomLeft = true;
    } catch {
      /* Preserve the cleanup receipt and fail below. */
    }
  } else {
    await page.evaluate(() => window.sameEndPilotTest.leave());
    cleanup.roomLeft = true;
  }
  const summary = {
    cleanup,
    sourceBrowserVersion: browser.version(),
    gateDefinition: {
      minimumSeconds: 180,
      minimumHealthyFraction: 0.9,
      maximumStartupSeconds: 30,
      maximumRejoinRecoverySeconds: 30,
      maximumUnhealthyRunSeconds: 4,
      audioPeakExclusiveMinimum: 0.001,
      toneDbExclusiveMinimum: -60,
      audioMethod: {
        fftSize: 2048,
        smoothingTimeConstant: 0,
        toneBin: 'round(440 * fftSize / sampleRate)',
        signal: 'maximum absolute time-domain sample',
      },
      intervalTargetSeconds: 2,
      videoRequires: [
        'at least 5 decoded frames per elapsed second',
        'playhead advances at least 70% of elapsed interval',
      ],
      interpretation: 'continuity evidence, not visual quality',
      transitionWindows:
        'startup and rejoin until first healthy interval; each bounded by 30 seconds',
    },
    scope: realCapture
      ? 'actual getDisplayMedia tab capture of synthetic picture/tone on Mac host with disposable Linux Chromium peers'
      : 'synthetic desktop Chromium on local Mac and disposable Linux browser peers',
    captureMode: realCapture
      ? 'Chrome auto-selected the controlled tab through getDisplayMedia; no personal screen'
      : 'synthetic MediaStream injected in the test browser',
    differentPublicAddresses,
    differentCloudRegions,
    publisher: {...publisher, unexpectedHttpRequests},
    viewers: results,
  };
  const output = process.env.PILOT_NETWORK_REPORT || 'network-report.json';
  await writeFile(output, JSON.stringify(summary, null, 2) + '\n', {mode: 0o600});
  if (publicUi) assert(cleanup.sourceStopped && cleanup.roomLeft, 'Host cleanup did not complete.');
  assert(
    unexpectedHttpRequests === 0 && results.every((r) => !r.unexpectedHttpRequests),
    'Unexpected HTTP request observed.',
  );
  if (publicUi && realCapture) {
    assert(
      publisher.joined && publisher.publisherState === 'encoding' && publisher.errorCount === 0,
      'Host was not healthy at final observation.',
    );
    assert(
      Number(process.env.PILOT_TEST_SECONDS || 90) >= 180,
      'Strict qualification requires at least 180 seconds.',
    );
    assert(
      Boolean(process.env.PILOT_REJOIN_REGION),
      'Strict qualification requires one explicit rejoin.',
    );
    for (const r of results) {
      const stable = r.intervals.filter((i) => i.phase === 'steady' && i.durationSeconds !== null);
      let run = 0,
        maxRun = 0;
      for (const i of stable) {
        run = i.healthy ? 0 : run + i.durationSeconds;
        maxRun = Math.max(maxRun, run);
      }
      const maxSampleGapSeconds = Math.max(0, ...stable.map((i) => i.durationSeconds));
      const observationSeconds =
        r.intervals.length > 1
          ? r.intervals.at(-1).elapsedSeconds - r.intervals[0].elapsedSeconds
          : 0;
      r.qualification = {
        observationSeconds,
        steadyIntervals: stable.length,
        healthyIntervals: stable.filter((i) => i.healthy).length,
        healthyFraction: stable.length ? stable.filter((i) => i.healthy).length / stable.length : 0,
        maxUnhealthyRunSeconds: maxRun,
        maxSampleGapSeconds,
        pass:
          observationSeconds >= 180 &&
          !r.failed &&
          r.joined &&
          r.receivedObjects > 0 &&
          !r.errorCount &&
          r.startupSeconds !== null &&
          r.startupSeconds <= 30 &&
          stable.length >= 50 &&
          stable.filter((i) => i.healthy).length / stable.length >= 0.9 &&
          maxRun <= 4 &&
          maxSampleGapSeconds <= 4 &&
          (!r.rejoined || (r.rejoinRecoverySeconds !== null && r.rejoinRecoverySeconds <= 30)),
      };
    }
    await writeFile(output, JSON.stringify(summary, null, 2) + '\n', {mode: 0o600});
    assert(
      results.find((r) => r.region === process.env.PILOT_REJOIN_REGION)?.rejoined,
      'Designated viewer did not rejoin.',
    );
    assert(
      results.every((r) => r.qualification.pass),
      'Strict interval qualification failed.',
    );
  } else
    assert(
      results.every(
        (r) =>
          !r.failed &&
          r.joined &&
          r.framesLast > r.framesFirst &&
          r.frameAdvanceSamples >= 3 &&
          r.audioPositiveSamples >= 3 &&
          r.receivedObjects > 0 &&
          !r.errorCount,
      ),
      'At least one viewer lacks repeated frame/audio observations or objects.',
    );
  if (process.env.PILOT_REJOIN_REGION && !(publicUi && realCapture)) {
    const r = results.find((x) => x.region === process.env.PILOT_REJOIN_REGION),
      other = results.find((x) => x.region !== process.env.PILOT_REJOIN_REGION);
    assert(
      r?.rejoined && r.postRejoinFrameAdvanceSamples >= 3 && r.postRejoinAudioPositiveSamples >= 3,
      'Rejoining viewer did not resume repeated picture and audio observations.',
    );
    assert(
      other?.middleFrameAdvanceSamples >= 2 && other.middleAudioPositiveSamples >= 2,
      'The other viewer lacks middle-window picture or audio observations.',
    );
  }
  console.log(JSON.stringify(summary));
  if (Number(process.env.PILOT_TEST_SECONDS) >= 1800)
    assert(
      results.every(
        (r) =>
          r.stableSamples > 0 &&
          r.stableFrameAdvanceSamples / r.stableSamples >= 0.9 &&
          r.stableAudioSamples / r.stableSamples >= 0.9 &&
          r.maxMissingVideoSamples <= 5 &&
          r.maxMissingAudioSamples <= 5 &&
          r.cacheBytesMax <= 64 * 1024 * 1024,
      ),
      'The 30-minute soak had sustained picture/audio stalls or exceeded its cache bound.',
    );
} catch {
  console.error(
    'Network test failed. No private invitations or network addresses are included in this output.',
  );
  process.exitCode = 1;
} finally {
  for (const p of processes) p.kill();
  await browser.close();
}
