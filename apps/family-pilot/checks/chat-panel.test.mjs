import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/chat-panel.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {CHAT_EMOJI,CHAT_HUES,QUICK_EMOJI,chatClock,chatInitial,chatRows,createChatPanel,createHues,emojiOnly,hueSlot,insertAtCaret,quickEmoji}=
 await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

const A='a'.repeat(16),B='b'.repeat(16);
const entry=(id,author,name,text,extra={})=>({id,author,name,text,role:'viewer',own:false,recipients:[],queued:[],accepted:[],arrivedAtMs:1_000_000,...extra});

test('only one to three emoji on their own count as emoji alone',()=>{
 for(const text of ['🔥','👍 ❤️','🥳🏆⚽','❤️‍🔥','🇬🇧','👍🏽'])assert.equal(emojiOnly(text),true,text);
 for(const text of ['','  ','Get in🔥','🔥🔥🔥🔥','ok','7','#'])assert.equal(emojiOnly(text),false,text);
});

test('an emoji goes in at the caret, replaces a selection, and respects the post limit',()=>{
 assert.deepEqual(insertAtCaret('Get in',6,6,'🔥'),{value:'Get in🔥',caret:8});
 assert.deepEqual(insertAtCaret('Get in',0,0,'🔥'),{value:'🔥Get in',caret:2});
 assert.deepEqual(insertAtCaret('Get out',4,7,'in'),{value:'Get in',caret:6});
 assert.deepEqual(insertAtCaret('abc',null,null,'!'),{value:'abc!',caret:4});
 assert.deepEqual(insertAtCaret('abc',99,2,'!'),{value:'abc!',caret:4});
 assert.equal(insertAtCaret('x'.repeat(280),280,280,'🔥'),undefined);
 // The limit counts characters as people see them, so an emoji takes one place of the 280.
 assert.equal(insertAtCaret('x'.repeat(279),279,279,'🔥').value.length,281);
});

test('each person keeps one colour and two people do not share one while colours remain',()=>{
 const hue=createHues(),keys=Array.from({length:CHAT_HUES.length},(_,i)=>'person-'+i);
 const given=keys.map(hue);
 assert.equal(new Set(given).size,CHAT_HUES.length);
 assert.deepEqual(keys.map(hue),given);
 assert(CHAT_HUES.includes(hue('one more than there are colours')));
 assert.equal(hueSlot('Ama'),hueSlot('Ama'));
 assert(hueSlot('Ama')>=0&&hueSlot('Ama')<CHAT_HUES.length);
});

test('initial and clock',()=>{
 assert.equal(chatInitial('  ama'),'A');assert.equal(chatInitial('🔥 élan'),'É');assert.equal(chatInitial('!!'),'?');
 assert.equal(chatClock(undefined),'');assert.equal(chatClock(NaN),'');
 assert.match(chatClock(Date.UTC(2026,11,2,21,5),'en-GB'),/^\d{2}:\d{2}$/);
});

test('a run from one person is grouped until someone else speaks, time passes or the name changes',()=>{
 const rows=chatRows([
  entry('1',A,'Ama','one'),
  entry('2',A,'Ama','two',{arrivedAtMs:1_060_000}),
  entry('3',B,'Ben','three',{arrivedAtMs:1_061_000}),
  entry('4',A,'Ama','four',{arrivedAtMs:1_062_000}),
  entry('5',A,'Ama','five',{arrivedAtMs:1_062_000+5*60_000+1}),
  entry('6',A,'Amara','six',{arrivedAtMs:1_062_000+5*60_000+2}),
  entry('7',A,'Amara','seven',{arrivedAtMs:undefined}),
 ]);
 assert.deepEqual(rows.map(row=>row.lead),[true,false,true,true,true,true,true]);
});

test('a reopened conversation follows message times, even when history arrived newest first',()=>{
 const early=entry('1',A,'Ama','First',{issuedAtMs:1000,arrivedAtMs:6000});
 const middle=entry('2',B,'Ben','Second',{arrivedAtMs:2000});
 const late=entry('3',B,'Ben','Third',{issuedAtMs:3000,arrivedAtMs:5000});
 const history=[late,middle,early];
 const rows=chatRows(history);
 assert.deepEqual(rows.map(row=>row.entry.id),['1','2','3']);
 assert.deepEqual(rows.map(row=>row.lead),[true,true,false]);
 assert.deepEqual(history.map(e=>e.id),['3','2','1']);
});

test('the issue time decides grouping when a message carries one',()=>{
 const rows=chatRows([entry('1',A,'Ama','one',{issuedAtMs:1000,arrivedAtMs:9_000_000}),entry('2',A,'Ama','two',{issuedAtMs:2000,arrivedAtMs:1})]);
 assert.deepEqual(rows.map(row=>row.lead),[true,false]);
});

test('a reply quotes the message it answers and always starts a new group',()=>{
 const own=entry('9',A,'Errol','mine',{own:true});
 const rows=chatRows([
  entry('1',B,'Ben','Who scored?'),own,
  entry('2',B,'Ben','Saka',{parent:{kind:'text',id:'1',author:B}}),
  entry('3',B,'Ben','to you',{parent:{kind:'text',id:'9',author:A}}),
  entry('4',B,'Ben','on the clip',{parent:{kind:'clip',id:'clip-1'}}),
  entry('5',B,'Ben','gone',{parent:{kind:'text',id:'missing',author:A}}),
  // The same id from a different author is a different message.
  entry('6',B,'Ben','other',{parent:{kind:'text',id:'1',author:A}}),
 ]);
 assert.deepEqual(rows.map(row=>row.quote),[undefined,undefined,{name:'Ben',text:'Who scored?'},{name:'You',text:'mine'},'post','post','post']);
 assert.deepEqual(rows.slice(2).map(row=>row.lead),[true,true,true,true,true]);
});

test('the quick row leads with what was used last and never repeats',()=>{
 assert.deepEqual(quickEmoji([]),[...QUICK_EMOJI]);
 const row=quickEmoji(['🏆','🔥']);
 assert.deepEqual(row.slice(0,2),['🏆','🔥']);assert.equal(row.length,QUICK_EMOJI.length);assert.equal(new Set(row).size,row.length);
});

test('the picker holds each emoji once, and every one is an emoji',()=>{
 const all=CHAT_EMOJI.flatMap(group=>group.items);
 assert(all.length>=120);assert.equal(new Set(all).size,all.length);
 for(const emoji of all)assert(emojiOnly(emoji),emoji);
 for(const emoji of QUICK_EMOJI)assert(all.includes(emoji),emoji);
});

test('without a real page the panel does nothing and breaks nothing',()=>{
 for(const root of [null,{},{ownerDocument:{defaultView:{}}},{ownerDocument:{defaultView:{},createElement(){return {}},getElementById:()=>null},querySelector(){return null}}]){
  const panel=createChatPanel(root,{input:{}});
  panel.render([entry('1',A,'Ama','one')],2);panel.clearReply();panel.reset();
  assert.equal(panel.replyParent(),undefined);
 }
});

test('the page carries one chat panel with its controls, before the feed',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 for(const id of ['chat-log','chat-empty','chat-latest','chat-replying','chat-reply-cancel','chat-quick','chat-emoji','chat-emoji-picker','chat-people','chat-close','chat-open','chat-unread','chat-text','chat-send'])
  assert.equal(html.split(`id="${id}"`).length-1,1,id);
 const panel=html.indexOf('id="room-composer"'),stream=html.indexOf('id="room-stream"');
 for(const id of ['chat-log','chat-quick','chat-emoji-picker','chat-text','chat-send']){const at=html.indexOf(`id="${id}"`);assert(at>panel&&at<stream,id)}
 assert(html.indexOf('id="chat-log"')<html.indexOf('id="chat-text"'),'Messages sit above the box');
 assert.match(html,/<ol id="chat-log"[^>]*role="log"/);
 assert.match(html,/<input id="chat-text"[^>]*enterkeyhint="send"/);
});
