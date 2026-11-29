// Runs every simulated room with the shipped settings and with today's one-at-a-time fetching, and writes the
// results as a page and as JSON (ADR-126). Use it after changing streaming-config.json:
//   npm run report:stream                 writes stream-swarm-report.html and .json in the current folder
//   npm run report:stream -- out/dir      writes them there
// To try settings without editing the file: STREAM_SWARM='{"serveAtOnce":4}' npm run report:stream
import {writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import shipped from '../streaming-config.json' with {type:'json'};
import {loadStreamModules,simulate} from './stream-swarm-sim.mjs';
import {scenarios,seeds} from './stream-swarm-scenarios.mjs';

const out=process.argv[2]??'.',modules=await loadStreamModules();
const raw=structuredClone(shipped);
if(process.env.STREAM_SWARM)Object.assign(raw.swarm,JSON.parse(process.env.STREAM_SWARM));
const config=modules.readStreamingConfig(raw);
const mean=(values)=>values.reduce((a,b)=>a+b,0)/values.length;
const rows=[];
for(const [name,make] of Object.entries(scenarios)){
  const row={name};
  for(const strategy of ['swarm','one-at-a-time']){
    const results=[];
    for(const seed of seeds)results.push(await simulate({modules,config,seed,seconds:300,strategy,...make(seed)}));
    row[strategy]={
      people:results[0].people,
      stalledPercent:mean(results.map(r=>r.rebuffer*100)),
      worstStalledPercent:Math.max(...results.map(r=>r.rebuffer*100)),
      fromSharerPercent:mean(results.map(r=>r.sourceShare*100)),
      sharerKbit:mean(results.map(r=>r.sourceUploadBps/1000)),
      startSeconds:mean(results.map(r=>(r.medianStartupMs??300_000)/1000)),
      neverStarted:mean(results.map(r=>r.neverStarted)),
      toldToShrink:mean(results.map(r=>r.lowerQuality)),
      highestRung:Math.max(...results.flatMap(r=>r.per.map(p=>p.rung))),
      peakMegabytes:Math.max(...results.flatMap(r=>r.per.map(p=>p.peakCacheBytes/1e6))),
    };
  }
  rows.push(row);
  console.log(name.padEnd(42),`stalled ${row.swarm.stalledPercent.toFixed(1)}% (today ${row['one-at-a-time'].stalledPercent.toFixed(1)}%)`,
    `from sharer ${row.swarm.fromSharerPercent.toFixed(0)}% (today ${row['one-at-a-time'].fromSharerPercent.toFixed(0)}%)`);
}
const esc=(s)=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const bar=(value,max,colour)=>`<svg width="140" height="12" role="img" aria-label="${value.toFixed(1)}"><rect width="140" height="12" fill="#eceff3"/><rect width="${Math.max(0,Math.min(140,140*value/max)).toFixed(1)}" height="12" fill="${colour}"/></svg>`;
const pair=(row,key,max,digits=0,unit='')=>{
  const now=row.swarm[key],today=row['one-at-a-time'][key];
  return `<td><div>${bar(now,max,'#1f6feb')} <b>${now.toFixed(digits)}${unit}</b></div><div class="today">${bar(today,max,'#9aa4b2')} ${today.toFixed(digits)}${unit}</div></td>`;
};
const growth=rows.filter(r=>/^\d+ laptops$|^one viewer$/.test(r.name));
const chart=(()=>{
  const w=520,h=220,pad=44,xs=growth.map(r=>r.swarm.people),maxX=Math.log(Math.max(...xs)),maxY=Math.max(...growth.map(r=>r['one-at-a-time'].sharerKbit))*1.1;
  const x=(n)=>pad+(w-pad-12)*Math.log(n)/maxX,y=(v)=>h-pad-(h-pad-12)*v/maxY;
  const line=(key,colour)=>`<polyline fill="none" stroke="${colour}" stroke-width="2.5" points="${growth.map(r=>x(r.swarm.people)+','+y(r[key].sharerKbit)).join(' ')}"/>`+
    growth.map(r=>`<circle cx="${x(r.swarm.people)}" cy="${y(r[key].sharerKbit)}" r="3.5" fill="${colour}"/>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" role="img" aria-label="What the sharer uploads as the room grows">
    <line x1="${pad}" y1="${h-pad}" x2="${w-8}" y2="${h-pad}" stroke="#333"/><line x1="${pad}" y1="8" x2="${pad}" y2="${h-pad}" stroke="#333"/>
    ${growth.map(r=>`<text x="${x(r.swarm.people)}" y="${h-pad+16}" text-anchor="middle" font-size="11">${r.swarm.people}</text>`).join('')}
    ${[0,0.5,1].map(f=>`<text x="${pad-6}" y="${y(maxY*f)+4}" text-anchor="end" font-size="11">${Math.round(maxY*f)}</text>`).join('')}
    <text x="${(w+pad)/2}" y="${h-6}" text-anchor="middle" font-size="12">people watching</text>
    <text x="12" y="${h/2}" font-size="12" transform="rotate(-90 12 ${h/2})" text-anchor="middle">kbit/s sent by the sharer</text>
    ${line('one-at-a-time','#9aa4b2')}${line('swarm','#1f6feb')}</svg>`;
})();
const html=`<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Same End stream: simulated rooms</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:24px auto;max-width:1080px;padding:0 16px;color:#1b1f24}h1{font-size:22px}h2{font-size:17px;margin-top:28px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #dde2e8;vertical-align:top;font-size:13px}
.today{color:#5b6570}.key span{display:inline-block;width:12px;height:12px;margin:0 4px 0 14px;vertical-align:-1px}.note{background:#f4f6f9;padding:10px 14px;border-left:4px solid #1f6feb}</style>
<h1>Same End stream: simulated rooms</h1>
<p class="note">This is a model, not a network. Each person has an upload and a download speed and a fixed delay per message; the scheduler, delay ladder and play-button rule are the real code. It shows whether the logic holds and which settings are worth trying on real devices. Averages of ${seeds.length} seeds, 300 simulated seconds, viewers joining after a minute unless the room says otherwise.</p>
<p class="key"><span style="background:#1f6feb"></span>shared buffer (new) <span style="background:#9aa4b2"></span>one at a time (how a live cast fetches today)</p>
<h2>What the sharer has to upload as the room grows</h2>${chart}
<p>The stream is ${Math.round(modules.streamBitsPerSecond(config,'laptop')/1000)} kbit/s. The sharer in these rooms can upload 1,500 kbit/s.</p>
<h2>Every room</h2>
<table><tr><th>Room</th><th>Time stalled</th><th>Came from the sharer</th><th>Seconds to start</th><th>Never started</th><th>Told to use a smaller picture</th><th>Highest delay rung</th><th>Peak memory</th></tr>
${rows.map(r=>`<tr><td><b>${esc(r.name)}</b><br>${r.swarm.people} watching</td>${pair(r,'stalledPercent',50,1,'%')}${pair(r,'fromSharerPercent',100,0,'%')}${pair(r,'startSeconds',40,1)}
<td><b>${r.swarm.neverStarted.toFixed(1)}</b><div class="today">${r['one-at-a-time'].neverStarted.toFixed(1)}</div></td><td>${r.swarm.toldToShrink.toFixed(1)}</td><td>D${r.swarm.highestRung}</td><td>${r.swarm.peakMegabytes.toFixed(0)} MB</td></tr>`).join('\n')}
</table>
<h2>Settings used</h2><pre style="white-space:pre-wrap;font-size:12px">${esc(JSON.stringify(raw,null,1))}</pre></html>`;
await mkdir(out,{recursive:true});
await writeFile(join(out,'stream-swarm-report.html'),html);
await writeFile(join(out,'stream-swarm-report.json'),JSON.stringify({config:raw,seeds,rows},null,1)+'\n');
console.log('Wrote '+join(out,'stream-swarm-report.html'));
