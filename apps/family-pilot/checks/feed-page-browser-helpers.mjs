import assert from 'node:assert/strict';

/** Find a post through the numbered feed before using any of its controls. */
export async function openFeedPost(page, post, timeout=30000){
  const deadline=Date.now()+timeout;
  const remaining=()=>Math.max(1,deadline-Date.now());
  await post.waitFor({state:'attached',timeout:remaining()});
  const position=()=>post.evaluate(row=>({
    shown:row.parentElement?.dataset.gridPage,
    target:row.dataset.gridPage,
  }));
  let {shown,target}=await position();
  const visited=new Set();
  while(shown!==undefined&&target!==undefined&&shown!==target){
    assert(!visited.has(shown),'feed pager did not advance towards the requested post');
    visited.add(shown);
    const name=Number(shown)<Number(target)?'Next page':'Previous page';
    await page.locator('.grid-head .grid-pager').getByRole('button',{name,exact:true}).click({timeout:remaining()});
    ({shown,target}=await position());
  }
  await post.waitFor({state:'visible',timeout:remaining()});
}

/** Page turns navigate. Only the post's separate trusted Play action starts a video. */
export async function playReadyVideo(page, post, timeout=30000){
  const deadline=Date.now()+timeout;
  await page.bringToFront();
  await openFeedPost(page,post,timeout);
  const play=post.locator('[data-action="play"]');
  await play.evaluate(button=>{
    button.removeAttribute('data-test-trusted-play');
    button.addEventListener('click',event=>{button.dataset.testTrustedPlay=String(event.isTrusted)},{capture:true,once:true});
  });
  await play.click({timeout:Math.max(1,deadline-Date.now())});
  assert.equal(await play.getAttribute('data-test-trusted-play'),'true','Play must be one trusted action');
}

/** A viewer who opted out of preparation can explicitly Get and then Play. */
export async function getAndPlayVideo(page,post,timeout=30000){
  const deadline=Date.now()+timeout;
  const remaining=()=>Math.max(1,deadline-Date.now());
  await page.bringToFront();
  await openFeedPost(page,post,remaining());
  const play=post.locator('button[data-action="play"]');
  if(!await play.isVisible()){
    await post.locator('button[data-action="get"][aria-disabled="false"]').click({timeout:remaining()});
    await play.waitFor({state:'visible',timeout:remaining()});
  }
  await playReadyVideo(page,post,remaining());
}
