import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/director-scroll.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createDirectorScroll}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
test('one owned move is observable by every listener until user input cancels it',()=>{
 const viewport={scrollY:10},container={scrollTop:0,ownerDocument:{defaultView:viewport}};
 const scroll=createDirectorScroll(container),target={scrollIntoView(){viewport.scrollY=120;container.scrollTop=40}};
 scroll.move(target);assert(scroll.ownsWindow());assert(scroll.ownsWindow());assert(scroll.ownsElement());assert(scroll.ownsElement());
 viewport.scrollY=130;assert(!scroll.ownsWindow());scroll.cancel();assert(!scroll.ownsElement());
});
test('known synchronous layout is owned even after the scroll-event window expires',()=>{
 const original=globalThis.performance;let time=0;globalThis.performance={now:()=>time};try{const viewport={scrollY:100},container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){return {top:0}}},scroll=createDirectorScroll(container);scroll.move({scrollIntoView(){viewport.scrollY=200}});for(const delay of [0,600]){time+=delay;scroll.layout(()=>{viewport.scrollY+=44});assert(scroll.ownsWindow());assert(scroll.ownsElement())}}finally{globalThis.performance=original}
});
test('layout never claims mismatched pending movement or a cancelled owner',()=>{
 const viewport={scrollY:100},container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){return {top:0}}},scroll=createDirectorScroll(container),target={scrollIntoView(){viewport.scrollY=200}};scroll.move(target);viewport.scrollY=215;scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsWindow());scroll.move(target);container.scrollTop=5;scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsElement());scroll.move(target);scroll.cancel();scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsWindow());scroll.move(target);scroll.layout(()=>{scroll.cancel();viewport.scrollY+=44});assert(!scroll.ownsWindow());
});
test('layout flush exposes an earlier pending scroll before ownership is considered',()=>{
 const viewport={scrollY:100};let pending=false;const container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){if(pending){viewport.scrollY+=20;pending=false}return {top:0}}},scroll=createDirectorScroll(container);scroll.move({scrollIntoView(){viewport.scrollY=200}});pending=true;scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsWindow());
});
test('known writes are owned only when no earlier scroll is awaiting observation',()=>{
 const listeners=[],viewport={scrollY:0,addEventListener(name,fn){if(name==='scroll')listeners.push(fn)}},container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){return {top:0}}},scroll=createDirectorScroll(container);
 scroll.write(()=>{container.scrollTop=50});assert(scroll.ownsElement());for(const listener of listeners)listener();scroll.cancel();container.scrollTop=75;scroll.write(()=>{container.scrollTop=100});assert.equal(scroll.ownsElement(),false,'an unobserved earlier movement cannot be claimed');for(const listener of listeners)listener();scroll.write(()=>{container.scrollTop=110});assert(scroll.ownsElement());
});

function fixture() {
    const viewport = {scrollY: 815};
    let pendingShift = 0;
    const container = {
        scrollTop: 0, ownerDocument: {defaultView: viewport},
        getBoundingClientRect() { viewport.scrollY += pendingShift; pendingShift = 0; return {top: 0}; },
    };
    const scroll = createDirectorScroll(container), write = scroll.layout;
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

test('the outer render owns reflow both inside and after a nested write', () => {
    const f = fixture(); f.move();
    f.write(() => {
        f.scroll.write(() => f.shiftOnLayout(123));
        f.shiftOnLayout(14);
    });
    f.container.getBoundingClientRect();
    assert.equal(f.viewport.scrollY, 952);
    assert(f.scroll.ownsWindow(), 'an inner mark must not strand the outer render tail');
});

test('a nested write cannot adopt movement that preceded the enclosing render', () => {
    for (const surface of ['window', 'container', 'pending layout']) {
        const f = fixture(); f.move();
        if (surface === 'window') f.viewport.scrollY += 20;
        else if (surface === 'container') f.container.scrollTop += 20;
        else f.shiftOnLayout(20);
        f.write(() => { f.scroll.write(() => f.shiftOnLayout(123)); f.shiftOnLayout(14); });
        f.container.getBoundingClientRect();
        assert.equal(f.scroll.ownsWindow(), false, surface);
    }
});

test('cancellation or a new move inside a nested write survives the outer render', () => {
    for (const action of ['cancel', 'move']) {
        const f = fixture(); f.move();
        f.write(() => {
            f.scroll.write(() => { if (action === 'cancel') f.scroll.cancel(); else f.move(900); });
            f.shiftOnLayout(-19);
        });
        f.container.getBoundingClientRect();
        assert.equal(f.scroll.ownsWindow(), false, action);
    }
});
