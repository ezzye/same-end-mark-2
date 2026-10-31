import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
const contexts=[];
const bounded=(promise,label)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(label+' timed out')),10000);promise.then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)})});
try{
 contexts.push(...await Promise.all([0,1,2].map(()=>browser.newContext())));
 const pages=await Promise.all(contexts.map(c=>c.newPage()));const failures=[];
 for(const p of pages){p.on('pageerror',e=>failures.push(e.name));await p.goto('http://127.0.0.1:4180/');await p.waitForFunction(()=>!!window.sameEndPilotTest)}
 const {inviteUrl}=await pages[0].evaluate(()=>window.sameEndPilotTest.createAndPublish());
 await pages[1].evaluate(url=>window.sameEndPilotTest.join(url,{forwarding:true}),inviteUrl);
 await pages[1].waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:40000});
 await pages[2].evaluate(url=>window.sameEndPilotTest.join(url,{forwarding:true}),inviteUrl);
 await pages[2].waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:40000});
 const samples=[];for(let n=0;n<12;n++){samples.push(await Promise.all(pages.map(p=>p.evaluate(()=>window.sameEndPilotTest.snapshot()))));await new Promise(r=>setTimeout(r,2000))}
 for(const index of [1,2]){const first=samples[0][index],last=samples.at(-1)[index];assert(last.presentedFrames>first.presentedFrames+30,'frames must keep advancing');assert(last.audioSignalPeak>.01,'decoded audio signal');assert(last.receivedObjects>first.receivedObjects+4,'continuous objects');assert.equal(last.errors.length,0,'viewer error');}
 await pages[1].evaluate(()=>window.sameEndPilotTest.pause());const before=await pages[1].evaluate(()=>window.sameEndPilotTest.snapshot().playhead);await new Promise(r=>setTimeout(r,3000));const after=await pages[1].evaluate(()=>window.sameEndPilotTest.snapshot().playhead);assert(after-before<.2,'deliberate pause must persist');await pages[1].evaluate(()=>window.sameEndPilotTest.play());
 await pages[0].evaluate(()=>window.sameEndPilotTest.stopPublisher());await new Promise(r=>setTimeout(r,3000));
 const summary={scope:'three isolated Chromium contexts on one Mac',browser:await browser.version(),viewers:samples.at(-1).slice(1).map(s=>({frames:s.presentedFrames,receivedObjects:s.receivedObjects,audioSignalPeak:s.audioSignalPeak,audioToneDb:s.audioToneDb,routes:s.routes,peerStats:s.peerStats,errorCount:s.errors.length})),pausePreserved:true,sourceStop:true,pageErrors:failures};
 assert.deepEqual(failures,[]);for(const p of pages)await p.evaluate(()=>window.sameEndPilotTest.leave());
 await writeFile('../../.local/pilot/app-browser-result.json',JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));
}finally{try{await bounded(Promise.all(contexts.map(context=>context.close())),'Context cleanup')}finally{await bounded(browser.close(),'Browser cleanup')}}
