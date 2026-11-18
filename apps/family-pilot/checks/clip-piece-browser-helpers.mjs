import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export async function generatedFixture(fixture) {
 const path = join(fixture,'synthetic.mp4');
 const ff = spawnSync('ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=640x360:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','6','-c:v','libx264','-profile:v','baseline','-level:v','3.0','-preset','ultrafast','-pix_fmt','yuv420p','-g','60','-keyint_min','60','-sc_threshold','0','-bf','0','-b:v','740k','-c:a','aac','-b:a','64k','-movflags','empty_moov+default_base_moof+frag_keyframe','-n',path], {timeout:20000, encoding:'utf8'});
 assert.equal(ff.status, 0, 'Synthetic video generation failed');
 const bytes = await readFile(path), boxes = [];
 for (let pos=0;pos<bytes.length;) {
  const size=bytes.readUInt32BE(pos), type=bytes.toString('ascii',pos+4,pos+8);
  assert(size>=8 && pos+size<=bytes.length,'Invalid fixture box');
  boxes.push({type,bytes:bytes.subarray(pos,pos+size)});
  pos+=size;
 }
 const init=Buffer.concat(boxes.filter(x=>x.type==='ftyp'||x.type==='moov').map(x=>x.bytes));
 const media=[];
 for(let i=0;i<boxes.length;i++) if(boxes[i].type==='moof') {
  assert.equal(boxes[i+1].type,'mdat');
  media.push(Buffer.concat([boxes[i].bytes,boxes[++i].bytes]));
 }
 assert.equal(media.length,3);
 assert(media.every(x=>x.length>100000),'Fixture needs independently missing pieces');
 const avc=init.indexOf(Buffer.from('avcC'));
 assert(avc>0&&init[avc+4]===1,'Absent H.264 configuration');
 const mime='video/mp4; codecs="avc1.'+init.subarray(avc+5,avc+8).toString('hex')+', mp4a.40.2"';
 const parts=[init,...media];
 const objects=parts.map((data, i)=>({kind:i?'media':'init',track:'muxed',sequence:i,
  mediaStartMs:i?(i-1)*2000:0,durationMs:i?2000:0,mime,codecConfigId:'reopen-generated',data:data.toString('base64')}));
 return {objects, parts, sha256:sha(Buffer.concat(parts)), bytes:parts.reduce((n, part)=>n+part.length,0)};
}

export const row = (page,id) => page.locator('li[data-entry-type="clip"][data-clip-id="'+id+'"]');
export const state = (page,id) => page.evaluate(id=>{
 const room=window.sameEndPilotTest?.sharedLinkState();
 const element=document.querySelector('li[data-clip-id="'+id+'"]');
 return {peers:window.sameEndPilotTest?.snapshot()?.peers, card:room?.clipRoom?.cards?.find(x=>x.clipId===id),
  viewer:room?.viewer, text:element?.innerText?.slice(0,700), format:element?.dataset.postFormat,
  status:document.querySelector('#watch-status')?.textContent, transfer:document.querySelector('#watch-transfer')?.textContent};
}, id);
export const completeVideo = value => value.format==='video' && !!(value.card?.memory?.complete || value.card?.disk?.indexed);
export const itemDescriptors = value => (value.card?.memory ?? value.card?.disk)?.descriptors;
export const ready = (page,count) => page.waitForFunction(n => window.sameEndPilotTest?.snapshot()?.peers === n &&
 !document.querySelector('#chat-send')?.disabled,count,{timeout:24000});
export async function chooseManualVideo(page) {
 const option=page.locator('#join-video-auto');
 if(!await option.isVisible()) await page.getByText('Data preferences',{exact:true}).click();
 await option.uncheck();
}
export async function joinRoom(page, invite, peers) {
 assert.equal(await page.locator('#join-video-auto').isChecked(),false,'Manual video must already be selected before admission');
 await page.fill('#invite-input',invite);
 await page.click('#join');
 await ready(page,peers);
 assert(!await page.locator('#stream-video-auto').isChecked());
}
export async function getClip(page,id){
 const post=row(page,id), button=post.locator('[data-action="get"]');
 await post.waitFor({state:'visible'});
 if(!await button.isVisible()) await post.locator('details > summary').click();
 await button.waitFor({state:'visible'});
 await page.waitForFunction(id=>document.querySelector('li[data-clip-id="'+id+'"] [data-action=get]')?.getAttribute('aria-disabled')==='false',id);
 await button.click();
}
export async function diskSnapshot(page,card,corrupt=null) {
 return page.evaluate(async ({card,corrupt})=>{
  const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  if(!(await indexedDB.databases()).some(x=>x.name==='same-end-social-feed-v1')) return {pieces:[],stored:null};
  const db=await request(indexedDB.open('same-end-social-feed-v1'));
  try{
   const ns=JSON.stringify([card.roomId,card.sourceKey]),tx=db.transaction(['posts','pieces'],corrupt?'readwrite':'readonly');
   const finished=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);});
   const store=tx.objectStore('pieces'),keys=IDBKeyRange.bound([ns,card.clipId],[ns,card.clipId,[]]);
   const [saved,rows]=await Promise.all([request(tx.objectStore('posts').get([ns,card.clipId])),request(store.getAll(keys))]);
   if(corrupt){
    const item=rows.find(x=>x.hash===corrupt.hash&&x.index===corrupt.index);
    if(!item)throw Error('Expected a real persisted candidate for corruption control');
    item.bytes[0]^=0xff;
    await request(store.put(item));
   }
   await finished;
   return {stored:saved?.record?.parent??null, pieces:rows.map(({descriptor,index,hash,bytes})=>({descriptor,index,hash,bytes:Array.from(bytes)}))};
  }finally{db.close();}
 },{card,corrupt});
}
export async function movingPlayback(page) {
 return page.evaluate(async()=>{
   const video=document.querySelector('#clip-player'), canvas=document.createElement('canvas');canvas.width=32;canvas.height=18;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   const sample=()=>{ctx.drawImage(video,0,0,32,18);return {time:video.currentTime,pixels:ctx.getImageData(0,0,32,18).data};};
   const a=sample();await new Promise(r=>setTimeout(r,250));const b=sample();
   let changedPixels=0;for(let i=0;i<a.pixels.length;i+=4)if(a.pixels[i]!==b.pixels[i]||a.pixels[i+1]!==b.pixels[i+1]||a.pixels[i+2]!==b.pixels[i+2])changedPixels++;
   const blob=await window.__observedPreviewBlobs.inspect(video.currentSrc);
   return {changedPixels,width:video.videoWidth,height:video.videoHeight,elapsed:b.time-a.time,blob};
  });
}
