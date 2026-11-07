import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const built = await build({
    stdin: {contents: "export {createPlaybackLayout} from './src/playback-layout'; export {createDirectorScroll} from './src/director-scroll';", resolveDir: process.cwd(), loader: 'ts'},
    bundle: true, format: 'esm', platform: 'node', write: false,
});
const {createPlaybackLayout, createDirectorScroll} = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'));

function fixture() {
    const viewport = {scrollY: 815};
    let pendingShift = 0;
    const container = {
        scrollTop: 0, ownerDocument: {defaultView: viewport},
        getBoundingClientRect() { viewport.scrollY += pendingShift; pendingShift = 0; return {top: 0}; },
    };
    const scroll = createDirectorScroll(container), write = createPlaybackLayout(scroll);
    const move = (y = 815) => scroll.move({scrollIntoView() { viewport.scrollY = y; }});
    return {viewport, container, scroll, write, move, shiftOnLayout: value => { pendingShift += value; }};
}

test('playing-state reflow stays owned through nested status and later controls', async () => {
    const f = fixture();
    f.move();
    f.write(() => {
        f.write(() => f.shiftOnLayout(-19)); // Programme status also updates stream status.
        f.shiftOnLayout(-8); // Writes after the nested call belong to the same layout.
    });
    assert.equal(f.viewport.scrollY, 788);
    assert(f.scroll.ownsWindow(), 'the app must not treat its own reflow as reader input');
    await Promise.resolve();
    f.write(() => f.shiftOnLayout(12)); // Controls run in a separate queued task.
    assert(f.scroll.ownsWindow());
    assert.equal(f.viewport.scrollY, 800);
});

test('a preceding unobserved movement is never adopted by a playback update', () => {
    for (const target of ['window', 'container', 'pending layout']) {
        const f = fixture(); f.move();
        if (target === 'window') f.viewport.scrollY += 20;
        else if (target === 'container') f.container.scrollTop += 20;
        else f.shiftOnLayout(20);
        f.write(() => { f.write(() => f.shiftOnLayout(-19)); });
        if (target === 'container') assert.equal(f.scroll.ownsElement(), false);
        f.container.getBoundingClientRect(); // The browser can flush after ownership was refused.
        assert.equal(f.scroll.ownsWindow(), false, target);
    }
});

test('reader cancellation inside or before a playback write remains authoritative', () => {
    for (const when of ['before', 'inside nested']) {
        const f = fixture(); f.move();
        if (when === 'before') f.scroll.cancel();
        f.write(() => {
            f.write(() => { if (when === 'inside nested') f.scroll.cancel(); });
            f.shiftOnLayout(-19);
        });
        assert.equal(f.scroll.ownsWindow(), false, when);
    }
});

test('a deliberate move during a playback update is not overwritten', () => {
    const f = fixture(); f.move();
    f.write(() => { f.write(() => f.move(900)); f.shiftOnLayout(-19); });
    f.container.getBoundingClientRect();
    assert.equal(f.scroll.ownsWindow(), false, 'later layout must not replace the new move identity');
});

test('throwing nested updates restore the outer scope for the next update', () => {
    const f = fixture(); f.move();
    const error = Error('status writer failed');
    assert.throws(() => f.write(() => f.write(() => { throw error; })), value => value === error);
    f.write(() => f.shiftOnLayout(-19));
    assert(f.scroll.ownsWindow(), 'the next outer write must flush and record its layout');
    assert.equal(f.viewport.scrollY, 796);
});
