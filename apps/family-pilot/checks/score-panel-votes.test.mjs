import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({stdin:{contents:"export * from './src/screen-reading'; export * from './src/score-watch';",resolveDir:process.cwd()},format:'esm',bundle:true,platform:'node',write:false});
const {readScreenReadingFrame,createScoreWatch,scoreWatchCall}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const engine={recognise:async crop=>crop};
const read=(text,confidence=86,extra={})=>readScreenReadingFrame({top:{text:'',confidence:0},bottom:{text,confidence},watchRibbons:true,...extra},engine);

test('a full clocked score can vote for a clip even if the panel outline was lost',async()=>{
 const calls=[],watch=createScoreWatch({onChange:c=>calls.push(c)});
 for(const [at,goals] of [[0,0],[12,0],[23,0],[26,0],[43,1],[49,1],[55,1]]){
  const r=await read('HAL '+goals+' - 0 MAR  34:'+String(at).padStart(2,'0'));
  assert.ok(r.scoreCueLayout);
  assert.deepEqual(r.ribbons,[r.reading.score]);
  watch.observe(at*1000,r.ribbons,{clock:r.reading.clock,layout:r.scoreCueLayout,score:r.reading.score});
 }
 assert.equal(calls.length,1);
 const cut=scoreWatchCall(calls[0]);
 assert.ok(cut.startMs<25_000&&cut.endMs>=29_000,'action before the delayed change');
});
test('an ambiguous, weak, clockless or disabled full-width read adds no automatic vote',async()=>{
 for(const result of [await read('HAL 1-0 MAR'),await read('HAL 1-0 MAR 34:25',19),await read('HAL 1-0 MAR 34:25',80,{watchRibbons:false}),await read('HAL 1-0 MAR 34:25',96,{splitEdges:['top']}),await read('HAL 1-0 MAR 34:25',99,{top:{text:'REPLAY',confidence:100}}),await read('HAL 1-0 MAR 34:25',99,{top:{text:'AAA 2-1 CCC 53:41',confidence:100}})])assert.equal(result.ribbons,undefined);
});

// Supply an original panel and independent canvas glyphs without needing a
// camera, a recognition worker or a system font in the Node test suite.
const glyphs=[
 '01110 10001 10001 10001 10001 10001 01110',
 '00100 01100 00100 00100 00100 00100 01110',
 '01110 10001 00001 00010 00100 01000 11111',
 '11110 00001 00001 01110 00001 00001 11110',
 '00010 00110 01010 10010 11111 00010 00010',
 '11111 10000 10000 11110 00001 00001 11110',
 '01110 10000 10000 11110 10001 10001 01110',
 '11111 00001 00010 00100 01000 01000 01000',
 '01110 10001 10001 01110 10001 10001 01110',
 '01110 10001 10001 01111 00001 00001 01110',
];
function panel(width,height,...digits){
 const data=new Uint8ClampedArray(width*height*4).fill(255);
 const unit=6;
 digits.slice(0,2).forEach((digit,i)=>{
  if(digit==null)return;
  const left=digits.length===1?17:[149,221][i]+(digits[2]??0),top=(height-7*unit)/2;
  glyphs[digit].split(' ').forEach((row,y)=>[...row].forEach((on,x)=>{
   if(on==='0')return;
   for(let u=0;u<unit;u++)for(let v=0;v<unit;v++){
    const k=4*((top+y*unit+v)*width+left+x*unit+u);
    data.fill(30,k,k+3);
   }
  }));
 });
 return {width,height,data};
}
test('two independent shapes back exactly one clip vote with no change to the published score',async t=>{
 const previous=[globalThis.document,globalThis.createImageBitmap];
 let closed=0,created=0;
 t.after(()=>{
  for(const [i,name] of ['document','createImageBitmap'].entries()){
   if(previous[i]===undefined)delete globalThis[name];else globalThis[name]=previous[i];
  }
 });
 globalThis.createImageBitmap=async blob=>({width:400,height:80,blob,close(){closed++}});
 globalThis.document={hidden:false,createElement(){
  created++;
  let digits;
  return {getContext:()=>({
   fillRect(){},drawImage(image){digits=image.blob.digits},putImageData(){},
   fillText(n){digits=[Number(n)]},getImageData:(x,y,w,h)=>panel(w,h,...digits),
  }),toBlob:cb=>cb(new Blob())};
 }};
 async function inspect({digits=[1,0],whole='HAL 1 0 MAR',colour='',confidence=94,allow=true,split=false,repeat=false,top=''}={}){
  const blob={digits},strip={blob,region:{edge:'bottom'}};
  const crop={top:{text:top,confidence:97},bottom:{text:'',confidence:0},strips:repeat?[strip,strip]:[strip],watchRibbons:allow,splitEdges:split?['bottom']:[]};
  const before=closed;
  const result=await readScreenReadingFrame(crop,{recognise:async b=>b===blob?{text:colour,confidence:69}:b instanceof Blob?{text:whole,confidence}:b});
  assert.ok(closed-before<=1);
  assert.equal(result.reading?.score,undefined);
  return result.ribbons;
 }
 for(const opts of [{},{colour:'AL10MAR'},{repeat:true},{digits:[1,0,-16]},{digits:[1,0,16]}]){
  assert.deepEqual(await inspect(opts),[{home:'HAL',homeGoals:1,awayGoals:0,away:'MAR'}]);
 }
 for(const opts of [{digits:[2,0]},{digits:[1,8]},{digits:[1,null]},{digits:[null,null]},
   {digits:[1,8,-16]},{digits:[1,0,-22]},{digits:[1,0,22]},
   {confidence:79},{colour:'HAL 2 0 MAR'},{colour:'XYZ10MAR'},{colour:'HAL 1 0 M X'},
   {whole:'HAL 1 0 MAR REPLAY'},{whole:'HAL 1 0 MAR\n2'},{allow:false},{split:true},{top:'REPLAY'},{top:'INSTANT REPLAY'}]){
  assert.equal(await inspect(opts),undefined,JSON.stringify(opts));
 }
 assert.equal(created,closed+1,'one canvas for each bitmap and one shared in-memory font bank');
});
