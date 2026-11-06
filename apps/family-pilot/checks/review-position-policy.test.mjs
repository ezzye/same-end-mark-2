import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateReviewPosition} from './review-position-policy.mjs';
const pair=()=>{const before={windowY:680,timelineTop:0,composerTop:6856.625,composerBottom:6902.625,memberRendered:true,timeRendered:true,memberConnected:true,timeConnected:true,summaryFocused:true,timeFocused:false,composerFocused:false,timeTabIndex:null,viewport:{width:1280,height:720},rects:{member:{top:309.5,bottom:350,left:0,right:500},time:{top:309.5,bottom:330,left:0,right:200},composer:{top:6856.625,bottom:6902.625,left:0,right:500}}};const after=structuredClone(before);after.summaryFocused=false;after.timeFocused=true;after.timeTabIndex='-1';after.composerTop=6932.59375;after.composerBottom=6978.59;after.rects.composer.top=after.composerTop;after.rects.composer.bottom=after.composerBottom;return {before,after}};
const ok=x=>evaluateReviewPosition(x.before,x.after).passed;
test('observed offscreen flow shift keeps reader anchor',()=>{const x=pair();assert(ok(x));assert.equal(evaluateReviewPosition(x.before,x.after).composerProtected,false)});
test('reader and scroll movement fail',()=>{for(const mutate of [x=>x.after.windowY+=9,x=>x.after.timelineTop+=9,x=>x.after.rects.member.top+=9,x=>x.after.rects.time.top+=9,x=>x.after.timeFocused=false]){const x=pair();mutate(x);assert(!ok(x))}});
test('visible composer movement fails',()=>{const x=pair();x.before.composerTop=600;x.before.composerBottom=646;x.before.rects.composer.top=600;x.before.rects.composer.bottom=646;assert(!ok(x))});
test('partially visible composer pushed offscreen fails',()=>{const x=pair();x.before.composerTop=710;x.before.composerBottom=756;x.before.rects.composer.top=710;x.before.rects.composer.bottom=756;assert(!ok(x))});
test('focused offscreen composer movement fails',()=>{const x=pair();x.before.composerFocused=true;assert(!ok(x))});
test('missing and nonfinite measurements fail',()=>{for(const mutate of [x=>delete x.before.rects.time,x=>x.after.windowY=NaN,x=>x.after.rects.composer.right=Infinity,x=>delete x.before.composerFocused]){const x=pair();mutate(x);assert(!ok(x))}});

test('disconnected or offscreen reader anchor fails',()=>{for(const mutate of [x=>x.before.memberConnected=false,x=>x.after.timeConnected=false,x=>x.before.timeRendered=false,x=>{x.before.rects.time.top=800;x.before.rects.time.bottom=820},x=>{x.after.rects.member.left=1300;x.after.rects.member.right=1400},x=>{x.after.rects.time.bottom=x.after.rects.time.top}]){const x=pair();mutate(x);assert(!ok(x))}});
