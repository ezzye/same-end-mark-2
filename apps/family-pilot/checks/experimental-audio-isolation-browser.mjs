// Real primary publisher and synthetic A/V. Never uses user media or external network.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
// Default: one fresh Node/browser per case. Explicit all/held/none3/healthy3 are
// diagnostic grouped runs; a grouped cleanup failure remains a failure.
if (!process.env.EXPERIMENTAL_ISOLATION_CASE) {
    let failures = 0;
    for (const mode of ['none', 'healthy', 'start', 'add', 'finalize']) {
        console.log(JSON.stringify({ phase: 'case-start', mode }));
        const env = { ...process.env, EXPERIMENTAL_ISOLATION_CASE: mode };
        delete env.EXPERIMENTAL_CLEANUP_ORDER;
        const code = await new Promise((resolve, reject) => { const child = spawn(process.execPath, [process.argv[1]], { stdio: 'inherit', env }); let timedOut = false, force; const timer = setTimeout(() => { timedOut = true; console.log(JSON.stringify({ phase: 'case-deadline', mode, action: 'SIGTERM to owned runner; browser cleanup unknown' })); child.kill('SIGTERM'); force = setTimeout(() => { console.log(JSON.stringify({ phase: 'runner-force-kill', mode })); child.kill('SIGKILL'); }, 5000); }, 60000); child.once('error', e => { clearTimeout(timer); clearTimeout(force); reject(e); }); child.once('exit', (code, signal) => { clearTimeout(timer); clearTimeout(force); resolve(timedOut ? 'deadline' : code ?? ('signal ' + signal)); }); });
        console.log(JSON.stringify({ phase: 'case-result', mode, code }));
        if (code !== 0)
            failures++;
    }
    if (failures)
        process.exitCode = 1;
}
else {
    const source = `import {startPublisher} from './src/media-source.ts';import {ExperimentalAudioRemux} from './src/experimental-audio.ts';
window.run=async(mode)=>{
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const c=canvas.getContext('2d');let n=0;
 const timer=setInterval(()=>{c.fillStyle=n++%2?'red':'blue';c.fillRect(0,0,320,180)},50);
 const audio=new AudioContext(),osc=audio.createOscillator(),dest=audio.createMediaStreamDestination();osc.connect(dest);osc.start();await audio.resume();
 const stream=canvas.captureStream(20);stream.addTrack(dest.stream.getAudioTracks()[0]);
 let publisher;const objects=[],states=[];let heldStarted=0,heldReleased=0,release;const h=mode==='none'?undefined:new ExperimentalAudioRemux();
 if(h){const original=h.start.bind(h);
  if(mode==='start')h.start=()=>{heldStarted++;return new Promise(r=>release=()=>{heldReleased++;r()})};
  else if(mode==='add'||mode==='finalize')h.start=()=>{const p=original();
   if(mode==='add')h.source.add=()=>{heldStarted++;return new Promise(r=>release=()=>{heldReleased++;r()})};
   else {const realFinalize=h.output.finalize.bind(h.output);h.output.finalize=()=>{heldStarted++;return new Promise((resolve,reject)=>release=()=>{heldReleased++;realFinalize().then(resolve,reject)})}}return p};
 }
 try{const began=performance.now();publisher=await startPublisher(stream,{signal:new AbortController().signal,experimentalAudio:h,width:320,height:180,frameRate:20,fragmentSeconds:2,onObject:o=>objects.push({kind:o.kind,sequence:o.sequence}),onState:s=>states.push(s)});
  const startupMs=performance.now()-began;await new Promise(r=>setTimeout(r,3500));const before=objects.length,stopAt=performance.now();await publisher.stop();publisher=undefined;const stopMs=performance.now()-stopAt,after=objects.length;
  await new Promise(r=>setTimeout(r,50));const branchAtStop=h?.status().state;
  if(release)release();if(mode==='start')h.cancel();
  const settled=h?await Promise.race([h.whenSettled(),new Promise((_,reject)=>setTimeout(()=>reject(Error('aux settlement timeout')),8000))]):undefined;
  return {mode,startupMs,stopMs,before,after,heldStarted,heldReleased,states,branchAtStop,settled:settled?.state};
 }finally{if(publisher)await publisher.stop().catch(()=>{});clearInterval(timer);stream.getTracks().forEach(t=>t.stop());osc.stop();await audio.close()}
};`;
    const bundle = (await build({ stdin: { contents: source, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, platform: 'browser', format: 'iife' })).outputFiles[0].text;
    const bounded = async (p, label, ms = 10000) => { let timer; try {
        return await Promise.race([p, new Promise((_, reject) => { timer = setTimeout(() => reject(Error(label + ' timed out')), ms); })]);
    }
    finally {
        clearTimeout(timer);
    } };
    const log = (phase, extra = {}) => console.log(JSON.stringify({ phase, ...extra }));
    function descendants(pid) { try {
        const lines = execFileSync('ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map(x => x.trim().split(/\s+/).map(Number));
        let found = new Set([pid]);
        for (let changed = true; changed;) {
            changed = false;
            for (const [child, parent] of lines)
                if (found.has(parent) && !found.has(child)) {
                    found.add(child);
                    changed = true;
                }
        }
        return [...found].filter(x => x !== pid);
    }
    catch (e) {
        inspectionError('descendants', e);
        return [];
    } }
    function processDetails(pids) { try {
        const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,pgid=,stat=,comm='], { encoding: 'utf8' }).trim().split('\n');
        return rows.map(row => { const m = row.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/); return m ? { pid: +m[1], ppid: +m[2], pgid: +m[3], state: m[4], name: m[5].split('/').pop() } : null; }).filter(x => x && pids.includes(x.pid)).map(x => { try {
            x.started = execFileSync('ps', ['-p', String(x.pid), '-o', 'lstart='], { encoding: 'utf8' }).trim();
        }
        catch (e) {
            x.started = null;
            inspectionError('process-start', e);
        } return x; });
    }
    catch (e) {
        inspectionError('process-details', e);
        return [];
    } }
    function alive(pid) { try {
        process.kill(pid, 0);
        return true;
    }
    catch (e) {
        if (e.code === 'ESRCH')
            return false;
        inspectionError('process-liveness', e);
        return true;
    } }
    const selection = process.env.EXPERIMENTAL_ISOLATION_CASE;
    const modes = selection === 'all' ? ['none', 'healthy', 'start', 'add', 'finalize'] : selection === 'held' ? ['start', 'add', 'finalize'] : selection === 'healthy3' ? ['healthy', 'healthy', 'healthy'] : selection === 'none3' ? ['none', 'none', 'none'] : [selection];
    assert(modes.every(mode => ['none', 'healthy', 'start', 'add', 'finalize'].includes(mode)), 'unknown mode');
    const order = process.env.EXPERIMENTAL_CLEANUP_ORDER || 'client-first';
    assert(['client-first', 'server-first', 'concurrent'].includes(order));
    const server = createServer((req, res) => res.end('<script>' + bundle + '</script>'));
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    let browser, browserServer, context, pid, exit, failed = false;
    const errors = [];
    function inspectionError(phase, error) { failed = true; errors.push(phase + ': inspection failed'); log('inspection-error', { phase, error: error.message }); }
    async function phase(name, fn, ms = 10000) { const at = Date.now(); try {
        await bounded(Promise.resolve().then(fn), name, ms);
        log(name, { ms: Date.now() - at, ok: true });
    }
    catch (e) {
        failed = true;
        errors.push(name + ': ' + e.message);
        log(name, { ms: Date.now() - at, ok: false, error: e.message });
    } }
    try {
        browserServer = await chromium.launchServer({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
        pid = browserServer.process().pid;
        browserServer.process().once('exit', (code, signal) => { exit = { code, signal }; log('owned-process-exit', exit); });
        browserServer.process().once('close', (code, signal) => log('owned-process-stdio-closed', { code, signal }));
        browser = await chromium.connect(browserServer.wsEndpoint());
        for (const mode of modes) {
            context = await browser.newContext();
            const page = await context.newPage();
            await page.goto('http://127.0.0.1:' + server.address().port);
            const r = await bounded(page.evaluate(mode => window.run(mode), mode), 'fixture', 25000);
            log('fixture', r);
            if (!['none', 'healthy'].includes(mode))
                assert(r.heldStarted > 0 && r.heldReleased > 0, 'fault was not reached and released');
            assert(r.startupMs < 12000);
            assert(r.stopMs < 4000, 'primary Stop waited on auxiliary');
            assert(r.after > r.before, 'primary final media not delivered');
            assert(r.states.includes('stopped'));
            if (mode === 'healthy' || mode === 'finalize')
                assert.equal(r.settled, 'finished');
            if (mode === 'add')
                assert.equal(r.settled, 'failed');
            if (mode === 'start')
                assert.equal(r.settled, 'cancelled');
            await phase('context-close', () => context.close());
            context = undefined;
        }
    }
    catch (e) {
        failed = true;
        errors.push('fixture: ' + e.message);
        log('fixture-error', { error: e.message });
    }
    finally {
        const owned = pid ? descendants(pid) : [];
        const identities = processDetails(owned);
        log('owned-process-before-cleanup', { pid, descendantCount: owned.length, descendants: identities });
        if (context)
            await phase('context-close', () => context.close());
        if (order === 'concurrent' && browser && browserServer)
            await Promise.all([phase('client-close', () => browser.close()), phase('server-close', () => browserServer.close())]);
        if (order === 'client-first' && browser)
            await phase('client-close', () => browser.close());
        if (order !== 'concurrent' && browserServer)
            await phase('server-close', () => browserServer.close());
        if (order === 'server-first' && browser)
            await phase('client-close', () => browser.close());
        if (pid && alive(pid)) {
            log('forced-cleanup', { reason: 'owned browser still alive after normal cleanup' });
            failed = true;
            await phase('owned-browser-kill', () => browserServer.kill(), 5000);
        }
        server.closeAllConnections();
        await phase('http-close', () => new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())));
        if (pid && (!exit || alive(pid))) {
            failed = true;
            errors.push('owned browser exit not observed');
        }
        let remaining = processDetails(owned.filter(alive));
        log('audit', { ownedPidAlive: pid ? alive(pid) : false, originalDescendantsAlive: remaining.length, remaining, exit, errors });
        if (remaining.length) {
            failed = true;
            errors.push('owned descendants remained after normal close');
            for (const signal of ['SIGTERM', 'SIGKILL']) {
                const current = processDetails(remaining.map(x => x.pid));
                for (const candidate of current) {
                    const original = identities.find(x => x.pid === candidate.pid);
                    if (original?.started && original.started === candidate.started && original.name === candidate.name) {
                        try {
                            process.kill(candidate.pid, signal);
                            log('forced-descendant-signal', { pid: candidate.pid, signal, started: candidate.started, name: candidate.name });
                        }
                        catch (e) {
                            log('signal-error', { pid: candidate.pid, error: e.message });
                        }
                    }
                    else
                        log('unverified-descendant', { pid: candidate.pid });
                }
                await new Promise(r => setTimeout(r, 500));
                remaining = processDetails(owned.filter(alive));
                if (!remaining.length)
                    break;
            }
            log('post-forced-audit', { remaining });
        }
    }
    if (failed) {
        process.exitCode = 1;
        setTimeout(() => { log('runner-forced-exit', { reason: 'cleanup did not finish' }); process.exit(1); }, 3000).unref();
    }
}
