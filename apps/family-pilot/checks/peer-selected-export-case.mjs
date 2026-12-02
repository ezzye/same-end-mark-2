import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {assertLocalSharedLink} from './direct-network-policy.mjs';

// Read only the current player/preview URL; do not retain unrelated object URLs.
export const inspectActiveMedia = element => element.evaluate(async el => {
  if (!el.src.startsWith('blob:')) throw Error('Expected an active local media blob');
  const blob = window.__directBlobRefs.get(el.src);
  if (!blob) throw Error('Active media blob unavailable');
  const data = await blob.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', data);
  return {size:data.byteLength, sha:Array.from(new Uint8Array(hash), x=>x.toString(16).padStart(2,'0')).join(''), type:blob.type, paused:el.paused};
});

export async function checkPeerSelectedExport({viewer, row, base, room, capability, clipId, sourceKey, bound, playedPath}) {
  const player=viewer.locator('#clip-player');
  const played=await bound(inspectActiveMedia(player));
  if (playedPath) {
    assert(playedPath.startsWith('/'), 'played output path must be absolute');
    const encoded=await bound(player.evaluate(async el=>{
      const blob=window.__directBlobRefs.get(el.src); if(!blob)throw Error('Played blob unavailable');
      const bytes=new Uint8Array(await blob.arrayBuffer());
      let text=''; for(let i=0;i<bytes.length;i+=16384) text+=String.fromCharCode(...bytes.subarray(i,i+16384));
      return btoa(text);
    }));
    await bound(writeFile(playedPath,Buffer.from(encoded,'base64'),{flag:'wx',mode:0o600}));
  }
  await bound(row.locator('[data-action="share-clip"]').click());
  const dialog=viewer.locator('dialog.selected-share[open]');
  await bound(dialog.locator('textarea').fill('Generated local capture'));
  await bound(dialog.getByRole('button',{name:'Prepare caption and room link',exact:true}).click());
  await bound(dialog.locator('[data-share-caption]').waitFor({state:'visible',timeout:60000}));
  const caption=await bound(dialog.locator('[data-share-caption]').innerText());
  const links=caption.match(/https?:\/\/\S+/g)||[];
  assert.equal(links.length,1);
  const url=assertLocalSharedLink(links[0],base,room,capability);
  assert.match(new URLSearchParams(url.hash.slice(1)).get('post')||'',new RegExp('^clip2:'+clipId+':'+sourceKey+':[a-f0-9]{64}$'));
  const [opening,empty,attribution,entry,...extra]=caption.split('\n');
  assert.equal(opening,'Generated local capture');
  assert.equal(empty,'');
  assert.match(attribution,/^(?:Image|Video) from the sharer\.$/);
  assert.equal(entry,`Join our room: ${links[0]}`);
  assert.equal(extra.length,0);
  assert(!caption.includes('Generated chat from local host')&&!caption.includes('Generated reply from local viewer'));
  await bound(dialog.getByRole('button',{name:'Close',exact:true}).click());

  // The post's Share control provides its caption and referral. The same post's video travels independently.
  await bound(row.locator('[data-action="send-video"]').click());
  await bound(dialog.getByRole('heading',{name:'Send video',exact:true}).waitFor());
  await bound(dialog.getByRole('button',{name:'Prepare selected media',exact:true}).click());
  const downloadButton=dialog.getByRole('button',{name:'Download media',exact:true});
  await bound(downloadButton.waitFor({state:'visible',timeout:60000}));
  assert(await bound(dialog.locator('[data-share-caption]').isHidden()));
  const preview=await bound(inspectActiveMedia(dialog.locator('video')));
  assert(preview.paused); assert.equal(preview.type,'video/mp4');
  assert.equal(preview.size,played.size); assert.equal(preview.sha,played.sha);
  const event=viewer.waitForEvent('download',{timeout:30000});
  await bound(downloadButton.click());
  const download=await bound(event);
  assert.match(download.suggestedFilename(),/^same-end-(?:smaller-)?clip-[a-f0-9]{12}\.mp4$/);
  const selected=await bound(readFile(await download.path()));
  const sha=createHash('sha256').update(selected).digest('hex');
  assert.equal(selected.length,played.size); assert.equal(sha,played.sha);
  await bound(dialog.getByRole('button',{name:'Close',exact:true}).click());
  return {href:links[0],postRef:new URLSearchParams(url.hash.slice(1)).get('post'),evidence:{playedBytes:played.size,downloadBytes:selected.length,sha256:sha,previewPaused:preview.paused,mediaType:preview.type,oneDirectLink:true,unrelatedChatExcluded:true}};
}
