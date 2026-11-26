import assert from 'node:assert/strict';

// Delay only the phone's reads of the signed page head. All peer traffic and
// coordinator replies still travel over their ordinary routes.
async function holdPageHead(phone) {
  let release;
  const gate = new Promise(resolve => {release = resolve;});
  const hold = async route => {
    const request = route.request();
    if (request.method() === 'POST' && request.postDataJSON().action === 'head') await gate;
    return route.continue();
  };
  await phone.route('**/api/page', hold);
  return async () => {
    release();
    if (!phone.isClosed()) await phone.unroute('**/api/page', hold);
  };
}

// This case gets a fresh unlisted test room after the ordinary composer cases.
export async function checkPhoneReceipt([desktop,phone], {settleScroll,visible,draftPreserved,stage}) {
  // Seed from the desktop so the phone has no prior posts awaiting receipts.
  const seed='newest-peer-fixture-receipt-seed-';
  const words=index=>seed+index+' '+Array(4).fill('Synthetic text for the older reading anchor.').join(' ');
  const headedPost = phone.locator('#room-timeline > li:visible').filter({hasText:words(4)});
  let releaseHead = async () => {};
  try {
    for(let index=0;index<10;index++){
     if(index===5){
      await phone.locator('.grid-where').getByText('Room conversation',{exact:true}).waitFor();
      releaseHead = await holdPageHead(phone);
     }
     await desktop.locator('#chat-text').fill(words(index));
     await desktop.locator('#chat-send').click();
     await phone.getByText(words(index),{exact:true}).first().waitFor();
     await phone.waitForTimeout(120);
    }
    const retry=phone.locator('#chat-retry-posts'),input=phone.locator('#chat-text');
    const passage=headedPost.locator('.card-body');
    const reading=()=>passage.evaluate(node=>({rect:node.getBoundingClientRect().toJSON(),same:window.__composerReceiptAnchor===node,
     title:document.querySelector('.grid-where')?.textContent,
     remaining:document.documentElement.scrollHeight-innerHeight-scrollY,retryHeight:document.getElementById('chat-retry-posts').getBoundingClientRect().height}));
    const snapshot=()=>phone.evaluate(()=>{
     const state=window.__composerSnapshot();delete state.readerNode;return state;
    });

    stage('phone-hold-post-receipt');
    await retry.waitFor({state:'hidden'});
    const pendingPost='newest-peer-fixture-phone-receipt';
    await desktop.evaluate(words=>{
     const probe=window.__newestPeer,prototype=RTCDataChannel.prototype,nativeSend=prototype.send;
     if(!probe.channels.some(channel=>channel.label.endsWith('room-chat-1')&&channel.readyState==='open')){
      throw Error('The host must have an open peer chat channel');
     }
     const held=new Map();
     let postId;
     const read=data=>{if(typeof data==='string')try{return JSON.parse(data)}catch{/* Other chat-channel data is not a receipt. */}};
     // A secondary transport can be open even while the app reports one peer.
     // The common receive observer also sees any chat channel opened after this point.
     probe.watchChat=event=>{
      if(!event.currentTarget.label.endsWith('room-chat-1'))return;
      const post=read(event.data);
      if((post?.type==='member-post/1'||post?.type==='text')&&post.text===words)postId??=post.id;
     };
     prototype.send=function(data){
      if(postId&&this.label.endsWith('room-chat-1')){
       const receipt=read(data);
       if(receipt?.type==='ack'&&receipt.id===postId){held.set(this,data);return;}
      }
      return nativeSend.call(this,data);
     };
     const restore=()=>{
      prototype.send=nativeSend;
      delete probe.watchChat;
      delete window.__composerHeldReceipt;
     };
     window.__composerHeldReceipt={
      get pending(){return held.size>0},
      restore,
      release(){
       restore();
       const originals=[...held].filter(([channel])=>channel.readyState==='open');
       if(!originals.length)throw Error('No held native receipt is on an open channel');
       for(const [channel,receipt] of originals)nativeSend.call(channel,receipt);
       return originals.length;
      }
     };
    },pendingPost);

    // Begin below Retry and far enough from the document end to avoid a clamp.
    await input.fill(pendingPost);
    await passage.evaluate(node=>{
     node.scrollIntoView({block:'center',behavior:'instant'});
     window.__composerReceiptAnchor=node;
    });
    await phone.mouse.move(260,400);
    await phone.mouse.wheel(0,12);
    await settleScroll(phone);
    const beforePending=await reading();
    assert(beforePending.retryHeight===0&&beforePending.remaining>120&&visible(beforePending.rect,(await snapshot()).bounds),
     'begin reading below the Retry control with space to scroll');
    await phone.locator('#chat-send').evaluate(button=>button.focus({preventScroll:true}));
    await phone.keyboard.press('Enter');
    await desktop.getByText(pendingPost,{exact:true}).first().waitFor();
    await desktop.waitForFunction(()=>window.__composerHeldReceipt.pending);
    await retry.waitFor({state:'visible'});
    await settleScroll(phone);
    const shown=await reading(),shownBounds=(await snapshot()).bounds;

    stage('phone-release-new-page-while-reading');
    await input.click();
    await input.fill('Unsent draft during peer acknowledgement');
    await input.evaluate(field=>field.setSelectionRange(6,18));
    await passage.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
    await settleScroll(phone);
    const pending=await reading(),draft=await snapshot();
    assert(pending.retryHeight>0&&pending.remaining>120&&visible(pending.rect,draft.bounds),'read below the pending Retry control with space to scroll');
    assert.match(pending.title,/Room conversation/,'the session title must be in the page heading');
    const verifiedHead=phone.waitForResponse(response=>{
     const request=response.request();
     return new URL(response.url()).pathname==='/api/page' && request.method()==='POST' &&
      request.postDataJSON().action==='head' && response.ok();
    },{timeout:20000});
    await releaseHead();
    await verifiedHead;
    await settleScroll(phone);
    const afterHead=await reading(),pageUpdated=await snapshot();
    draftPreserved(pageUpdated,draft);
    const headDeltaPx=afterHead.rect.top-pending.rect.top;
    assert(afterHead.same&&afterHead.retryHeight===pending.retryHeight&&visible(afterHead.rect,pageUpdated.bounds));
    assert.equal(afterHead.title,pending.title,'a newer signed snapshot keeps the heading outside the posts');
    assert(Math.abs(headDeltaPx)<=2,'receiving the signed snapshot must preserve the passage (delta '+headDeltaPx+'px)');

    stage('phone-acknowledge-post-while-reading');
    const heldChannels=await desktop.evaluate(()=>window.__composerHeldReceipt.release());
    await retry.waitFor({state:'hidden'});
    await settleScroll(phone);
    const acknowledged=await reading(),current=await snapshot();
    draftPreserved(current,draft);
    const appearedPx=shown.rect.top-beforePending.rect.top,disappearedPx=acknowledged.rect.top-afterHead.rect.top;
    assert(shown.same&&shown.retryHeight>0&&visible(shown.rect,shownBounds));
    assert(acknowledged.same&&acknowledged.retryHeight===0&&visible(acknowledged.rect,current.bounds));
    assert(Math.abs(appearedPx)<=2&&Math.abs(disappearedPx)<=2,
     'Retry must preserve the older passage while appearing ('+appearedPx+'px) and collapsing ('+disappearedPx+'px)');
    return {beforePending,shown,pending,afterHead,acknowledged,appearedPx,headDeltaPx,disappearedPx,heldChannels,draftPreserved:true};
  } finally {
    await releaseHead();
  }
}
