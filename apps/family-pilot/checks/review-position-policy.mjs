// Test observer: protect the reading anchor, and the composer when visible or focused.
export function evaluateReviewPosition(before,after){
 const finite=Number.isFinite, metrics=x=>!!x&&['windowY','timelineTop','composerTop','composerBottom'].every(k=>finite(x[k]))&&['member','time','composer'].every(k=>x.rects?.[k]&&['top','bottom','left','right'].every(v=>finite(x.rects[k][v])))&&x.composerTop===x.rects.composer.top&&x.composerBottom===x.rects.composer.bottom&&['member','time','composer'].every(k=>x.rects[k].bottom>=x.rects[k].top&&x.rects[k].right>=x.rects[k].left)&&x.viewport&&finite(x.viewport.width)&&finite(x.viewport.height)&&x.viewport.width>0&&x.viewport.height>0&&typeof x.memberRendered==='boolean'&&typeof x.timeRendered==='boolean'&&typeof x.memberConnected==='boolean'&&typeof x.timeConnected==='boolean'&&typeof x.summaryFocused==='boolean'&&typeof x.timeFocused==='boolean'&&typeof x.composerFocused==='boolean';
 if(!metrics(before)||!metrics(after))return {policy:'review-anchor-visible-composer-v1',valid:false,passed:false};
 const delta=(a,b)=>Math.abs(a-b)<=8;
 const intersects=x=>{const r=x.rects.composer;return r.bottom>0&&r.top<x.viewport.height&&r.right>0&&r.left<x.viewport.width};
 const composerProtected=intersects(before)||intersects(after)||before.composerFocused||after.composerFocused;
 const anchorVisible=(x,k)=>{const r=x.rects[k];return r.bottom>r.top&&r.right>r.left&&r.bottom>0&&r.top<x.viewport.height&&r.right>0&&r.left<x.viewport.width};
 const anchor=before.memberRendered&&before.timeRendered&&after.memberRendered&&after.timeRendered&&before.memberConnected&&before.timeConnected&&after.memberConnected&&after.timeConnected&&['member','time'].every(k=>anchorVisible(before,k)&&anchorVisible(after,k));
 const focus=before.summaryFocused&&after.timeFocused&&after.timeTabIndex==='-1';
 const reader=delta(before.windowY,after.windowY)&&delta(before.timelineTop,after.timelineTop)&&delta(before.rects.member.top,after.rects.member.top)&&delta(before.rects.time.top,after.rects.time.top);
 const composer=!composerProtected||delta(before.composerTop,after.composerTop)&&delta(before.composerBottom,after.composerBottom);
 return {policy:'review-anchor-visible-composer-v1',valid:true,passed:anchor&&focus&&reader&&composer,anchor,focus,reader,composer,composerProtected,beforeIntersects:intersects(before),afterIntersects:intersects(after)};
}
