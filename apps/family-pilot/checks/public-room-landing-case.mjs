import assert from 'node:assert/strict';

// Only this exact declared top-level GET is exempted from the wrapper's query ban.
export function allowedPublicLandingRequest(request, declaredUrl) {
 return !!declaredUrl && request.method() === 'GET' && request.resourceType() === 'document' && request.url() === declaredUrl;
}

// A local test navigation uses the canonical helper's query on the local origin.
export function localLandingUrl(canonical, base, expectedId) {
 const publicUrl=new URL(canonical), local=new URL(base);
 assert.equal(publicUrl.origin,'https://www.sameend.com');
 assert.equal(publicUrl.pathname,'/');
 assert.equal(publicUrl.hash,'');
 assert.deepEqual([...publicUrl.searchParams.entries()],[['publicRoom',expectedId]]);
 assert.equal(local.pathname,'/');assert.equal(local.search,'');assert.equal(local.hash,'');
 local.search=publicUrl.search;return local.href;
}

export async function runPublicRoomLandingCase({host,viewer,invite,base,publicRoomLink,declareLanding,ready,wait,passiveCheckpoint,assertNoPlaySinceNavigation,result}) {
 const roomId=new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
 assert(roomId,'host setup requires public room id');
 const canonical=publicRoomLink(roomId),local=localLandingUrl(canonical,base,roomId);
 declareLanding(local);
 const events={directoryRequests:0,joinRequests:0};
 viewer.on('request',r=>{try{const u=new URL(r.url());if(u.origin!==new URL(base).origin)return;if(r.method()==='POST'&&u.pathname==='/api/directory'){const body=JSON.parse(r.postData()||'{}');if(body.action==='request')events.directoryRequests++}if(r.method()==='POST'&&['/api/rooms','/api/socket-ticket'].includes(u.pathname))events.joinRequests++}catch{events.joinRequests++}});
 const crumbs=[];result.evidence.publicRoomLanding={canonicalOrigin:'https://www.sameend.com',canonicalPath:'/',queryKeys:['publicRoom'],localLoopbackNavigation:true,breadcrumbs:crumbs};
 const snapshot=async step=>{const sockets=await viewer.evaluate(()=>window.__socialWire?.sockets.length??-1);const panel=await viewer.locator('#viewer-panel').isVisible();crumbs.push({step,requestPosts:events.directoryRequests,joinPosts:events.joinRequests,sockets,viewerPanelVisible:panel});return {sockets,panel}};
 const notJoined=async step=>{const s=await snapshot(step);assert.equal(events.joinRequests,0,step+' sent join request');assert.equal(s.sockets,0,step+' opened socket');assert.equal(s.panel,false,step+' opened room');await assertNoPlaySinceNavigation(viewer)};
 // Before listing, exactly the same targeted public route must not reveal a request form.
 const landingResponse=await viewer.goto(local,{waitUntil:'load'});assert.equal(landingResponse?.status(),200,'public room landing must return HTTP 200');await wait(viewer,()=>document.querySelector('#directory-status')?.textContent.includes('unavailable'),undefined,20000);
 assert.equal(await viewer.locator('#directory-rooms form').count(),0);assert.equal(events.directoryRequests,0);await notJoined('unlisted');
 await host.locator('#directory-host > summary').click();
 const form=host.locator('#directory-listing');await form.locator('[name="title"]').fill('Synthetic public room');await form.locator('[name="description"]').fill('Generated local test listing');await form.locator('[name="host"]').fill('Synthetic host');await form.locator('[name="listed"]').check();await form.locator('button[type="submit"], button:not([type])').first().click();
 await wait(host,()=>document.querySelector('#directory-host-status')?.textContent==='Room listing saved. People can request an invitation.',undefined,20000);
 // Intercept only the browser handoff; this does not read or write the OS clipboard.
 await host.evaluate(()=>{window.__publicCopyCalls=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__publicCopyCalls.push(text)}}})});
 await host.locator('#directory-copy-public').click();
 await wait(host,()=>window.__publicCopyCalls?.length===1,undefined,10000);
 const copied=await host.evaluate(()=>window.__publicCopyCalls[0]);assert.equal(copied,canonical);
 localLandingUrl(copied,base,roomId);result.checks.publicRoomCopyHandoff=true;
 crumbs.push({step:'public link copied to browser handoff',canonicalValidated:true});
 await viewer.goto(local,{waitUntil:'load'});await wait(viewer,()=>document.querySelector('#directory-rooms form')!=null,undefined,20000);
 assert.equal(events.directoryRequests,0);await notJoined('listed before request');
 const card=viewer.locator('#directory-rooms .directory-card');assert.equal(await card.count(),1);await card.locator('input[name="name"]').fill('Synthetic visitor');await card.locator('textarea[name="message"]').fill('Local test request');
 await card.getByRole('button',{name:'Request invitation'}).click();await wait(viewer,()=>document.querySelector('#directory-rooms')?.textContent.includes('Request sent'),undefined,20000);
 assert.equal(events.directoryRequests,1);await notJoined('request pending');
 await host.locator('#directory-review').click();await wait(host,()=>[...document.querySelectorAll('#directory-requests button')].some(x=>x.textContent==='Approve'),undefined,20000);
 await host.locator('#directory-requests').getByRole('button',{name:'Approve',exact:true}).click();await wait(host,()=>document.querySelector('#directory-host-status')?.textContent.includes('Invitation approved'),undefined,20000);
 await wait(viewer,()=>[...document.querySelectorAll('#directory-pending button')].some(x=>x.textContent==='Join room'),undefined,25000);
 assert.equal(events.directoryRequests,1);await notJoined('approved before explicit join');
 await viewer.evaluate(()=>{document.querySelector('#join-video-auto').checked=false});
 const joinEvidence=await passiveCheckpoint(viewer,'public room explicit join',async()=>{await viewer.locator('#directory-pending').getByRole('button',{name:'Join room',exact:true}).click();await Promise.all([ready(host),ready(viewer)])},1200);
 crumbs.push({step:'explicit join ready',requestPosts:events.directoryRequests,joinObserved:events.joinRequests>0});
 result.checks.publicRoomLanding=true;
 return joinEvidence;
}
