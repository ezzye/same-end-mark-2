import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';import ts from 'typescript';import {fileURLToPath} from 'node:url';
const appDir=fileURLToPath(new URL('../',import.meta.url)),source=await readFile(appDir+'src/'+(process.env.APP_SOURCE??'app.ts'),'utf8');
const ast=ts.createSourceFile('app.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);let getter;
function visit(node){if(ts.isGetAccessorDeclaration(node)&&node.name.getText(ast)==='preservedLive'){if(getter)throw Error('duplicate getter');getter=node.getText(ast)}ts.forEachChild(node,visit)}visit(ast);if(!getter)throw Error('preservedLive getter missing');
const code=`import {retainedTerminalConsumed} from './src/app-retained-health';export function get(retainedAudio:any,retainedSourceSeen:boolean,roomProfile="legacy"){const CHAT_ROOM_PROFILE="social";return ({${getter}}).preservedLive}`;
const result=await build({stdin:{contents:code,resolveDir:appDir,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});const {get}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const status=(receiverPhase,cursor,edge)=>({failed:null,receiver:{phase:receiverPhase,ledger:{cursor,receivedEdge:edge}},playback:{phase:'ended',native:{state:'ended'}}});
const bridge=s=>({status:()=>s,pauseCommitted:()=>true,previewReservation:()=>({ok:false}),reserve:()=>({ok:false})});
test('local drain at old boundary still requires reservation',()=>assert.equal(get(bridge(status('awaiting-media',6,6)),true).requiresReservation(),true));
test('source ended before its full edge was heard still requires reservation',()=>assert.equal(get(bridge(status('ended',6,7)),true).requiresReservation(),true));
test('fully heard and verified source end releases requirement',()=>assert.equal(get(bridge(status('ended',7,7)),true).requiresReservation(),false));
test('a previously seen retained source remains protected if its bridge is missing',()=>assert.equal(get(undefined,true).requiresReservation(),true));
test('a room with no retained source has no preserved-live getter',()=>assert.equal(get(undefined,false),undefined));

test('social feed never reserves a continuous source, even with retained bytes',()=>{for(const b of [undefined,bridge(status('awaiting-media',6,6)),bridge(status('ended',7,7))]) assert.equal(get(b,true,'social'),undefined)});
