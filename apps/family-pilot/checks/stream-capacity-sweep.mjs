// How close does the stream get to the most any scheme could carry? (ADR-126)
//
// For a sharer who can upload S, viewers who can upload u1..uN, and a picture costing r, no scheme can do better than
//   r <= min(S, (S + u1 + ... + uN) / N)                       (Kumar, Liu and Ross, 2007)
// "Load" is r divided by that ideal bound: at or below 1 capacity is not ruled out; above 1 it is impossible.
// The bound assumes a single stream, full connectivity and sufficient downloads; churn changes the available capacity. This runs simulated
// rooms across sizes and loads and reports where the rules in src/ stop playing cleanly.
//
//   node checks/stream-capacity-sweep.mjs [--sizes 3,6,12,25,50] [--seeds 2] [--seconds 300] [--json out.json]
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {loadStreamModules,simulate,random} from './stream-swarm-sim.mjs';

const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i<0?fallback:process.argv[i+1];};
export const limit=(S,ups)=>Math.min(S,(S+ups.reduce((a,b)=>a+b,0))/ups.length);

/** Rooms: every shape is described by the sharer's upload and each viewer's, as multiples of the picture's cost. */
export function shapes(n){
  const all=(v)=>Array(n).fill(v);
  const mixed=(share,low,high)=>Array.from({length:n},(_,i)=>i<Math.round(n*share)?low:high);
  return [
    // sharer barely above one copy, viewers with plenty: the limit is the sharer
    {name:'sharer 1.1, viewers 3',S:1.1,ups:all(3)},
    {name:'sharer 1.3, viewers 3',S:1.3,ups:all(3)},
    {name:'sharer 2, viewers 3',S:2,ups:all(3)},
    // viewers can only just pass on what they get: the limit is the room's total
    {name:'sharer 2, viewers 1.1',S:2,ups:all(1.1)},
    {name:'sharer 2, viewers 1.3',S:2,ups:all(1.3)},
    {name:'sharer 1.3, viewers 1.3',S:1.3,ups:all(1.3)},
    // half the room receives only (phones on mobile data), the rest must carry them
    {name:'sharer 2, half receive-only, rest 3',S:2,ups:mixed(0.5,0,3)},
    {name:'sharer 1.3, half receive-only, rest 2.6',S:1.3,ups:mixed(0.5,0,2.6)},
    // one strong viewer and many weak
    {name:'sharer 1.5, most 0.5, a few 6',S:1.5,ups:mixed(0.8,0.5,6)},
    // more than the room can carry: nothing should play cleanly, and nothing should break
    {name:'sharer 2, viewers 0.5 (over the limit when large)',S:2,ups:all(0.5)},
  ];
}

export async function sweep({sizes=[3,6,12,25,50],seeds=2,seconds=300,configure=c=>c,trial={},onRow=()=>{}}={}){
  const modules=await loadStreamModules();
  const config=configure(modules.readStreamingConfig(JSON.parse(await readFile(new URL('../streaming-config.json',import.meta.url),'utf8'))));
  const r=modules.streamBitsPerSecond(config,'laptop');
  const rows=[];
  for(const n of sizes)for(const shape of shapes(n)){
    const bound=limit(shape.S,shape.ups),load=1/bound;
    const row={n,shape:shape.name,sharerUpload:shape.S,load:+load.toFixed(2),feasible:load<=1,runs:[]};
    for(let seed=1;seed<=seeds;seed++){
      const rand=random(seed*104729+n);
      const people=shape.ups.map((u,i)=>({id:'v'+String(i).padStart(3,'0'),device:'laptop',upBps:u*r,downBps:trial.slowDownloads&&i%2?trial.slowDownloads*r:30_000_000,serves:u>0,joinAt:20_000+rand()*5000}));
      if(trial.churn){
        // The strongest spreader leaves half way, a quarter of the room arrives late, and one person comes and goes.
        const strongest=people.reduce((a,b)=>b.upBps>a.upBps?b:a);strongest.leaveAt=150_000;
        people.forEach((p,i)=>{if(p!==strongest&&i%4===1)p.joinAt=110_000+rand()*20_000;});
        const last=people.at(-1);if(last!==strongest)last.leaveAt=200_000;
      }
      const out=await simulate({modules,config,seed,seconds,people,lossRate:trial.loss??0,source:{upBps:shape.S*r},trial,strategy:trial.strategy??'swarm'});
      const stalled=out.per.reduce((a,p)=>a+p.stalledMs,0)/1000/n,starts=out.per.map(p=>p.startupMs).filter(v=>v!==null);
      row.runs.push({seed,neverStarted:out.neverStarted,stalledSecondsPerViewer:stalled,worstStalledSeconds:Math.max(...out.per.map(p=>p.stalledMs))/1000,stalls:out.stalls,
        worstStartSeconds:starts.length?Math.round(Math.max(...starts)/1000):null,lateStalls:out.per.reduce((c,p)=>c+p.stallTimes.filter(ms=>ms>120_000).length,0),sharerShare:+out.sourceShare.toFixed(2),
        sharerUploadUsed:out.sourceWireUploadBps/(shape.S*r),topRung:Math.max(...out.per.map(p=>p.rung))});
    }
    row.clean=row.runs.every(x=>x.neverStarted===0&&x.worstStalledSeconds<1);
    // Settled: everyone got a picture, and whatever stalls there were came early, while the delay was finding its level.
    row.settled=row.runs.every(x=>x.neverStarted===0&&x.lateStalls===0);
    rows.push(row);onRow(row);
  }
  return {r,rows};
}

if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const sizes=arg('sizes','3,6,12,25,50').split(',').map(Number);
  const trial=JSON.parse(arg('trial','{}')),set=JSON.parse(arg('set','{}'));
  const result=await sweep({trial,configure:c=>{for(const [k,v] of Object.entries(set)){const path=k.split('.');let o=c;for(const part of path.slice(0,-1))o=o[part];o[path.at(-1)]=v;}return c;},sizes,seeds:Number(arg('seeds','2')),seconds:Number(arg('seconds','300')),onRow:row=>{
    const a=row.runs.map(x=>`${x.neverStarted?x.neverStarted+' never; ':''}${x.stalledSecondsPerViewer.toFixed(1)}s mean / ${x.worstStalledSeconds.toFixed(1)}s worst stalled, start ${x.worstStartSeconds}s, sharer ${Math.round(x.sharerShare*100)}% (ideal ${Math.round(100/row.n)}), D${x.topRung}`).join(' | ');
    console.log(`${String(row.n).padStart(3)} ${row.shape.padEnd(50)} load ${row.load.toFixed(2)} ${row.clean?'clean ':!row.feasible?'over  ':row.settled?'settles':'FAILS '} ${a}`);
  }});
  const feasible=result.rows.filter(x=>x.feasible);
  const all=feasible.flatMap(x=>x.runs),mean=f=>(all.reduce((a,x)=>a+f(x),0)/all.length).toFixed(1);
  console.log(`\n${feasible.filter(x=>x.clean).length} of ${feasible.length} rooms inside the ideal bound played cleanly (every viewer stalled less than 1s), ${feasible.filter(x=>x.settled).length} settled. Per run: never started ${mean(x=>x.neverStarted)}, stalled ${mean(x=>x.stalledSecondsPerViewer)} s/viewer, worst start ${mean(x=>x.worstStartSeconds??300)} s.`);
  if(arg('json'))await writeFile(arg('json'),JSON.stringify(result,null,1));
}
