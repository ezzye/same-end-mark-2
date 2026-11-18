/** Hears excitement in the shared programme's sound, on the sharer's laptop (ADR-072). Three signs, all from the
 * owner's knowledge of football coverage: the crowd gets louder, the commentator's voice rises in pitch, and the
 * referee's whistle often closes the incident. A sustained rise opens a "surge"; quiet, a whistle or twenty seconds
 * closes it, and the surge is reported once as a moment worth a clip. Only numbers leave this module: no audio is
 * kept or sent. It is a hint and can be wrong: music, a goal elsewhere on a split screen or a noisy advert also rise. */
export type ExcitementEvent = {startMs:number; endMs:number; levelRiseDb:number; pitchRise:number; endedBy:'whistle'|'quiet'|'length'};
export type ExcitementOptions = {rate?:number; onEvent:(event:ExcitementEvent)=>void};

const WARM_UP_MS=10_000, BASE_TAU_MS=30_000, SHORT_TAU_MS=1_000;
const RISE_DB=6, RISE_WITH_PITCH_DB=2, PITCH_RISE=1.22, OPEN_MS=1_200, GAP_MS=400, CLOSE_MS=1_500, MAX_MS=20_000, COOLDOWN_MS=45_000, REARM_QUIET_MS=2_500;
const SILENCE_DB=-60, WHISTLE_LOW_HZ=2_500, WHISTLE_HIGH_HZ=4_800, WHISTLE_SHARE=0.45, WHISTLE_BLOCKS=2;

function fftMagnitudes(block:Float32Array):Float32Array {
  const n=block.length,re=new Float32Array(n),im=new Float32Array(n);
  for(let i=0;i<n;i++)re[i]=block[i]*(0.5-0.5*Math.cos(2*Math.PI*i/(n-1)));
  for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){const t=re[i];re[i]=re[j];re[j]=t}}
  for(let len=2;len<=n;len<<=1){const ang=-2*Math.PI/len,wr=Math.cos(ang),wi=Math.sin(ang);for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let k=0;k<len/2;k++){const a=i+k,b=a+len/2,xr=re[b]*cr-im[b]*ci,xi=re[b]*ci+im[b]*cr;re[b]=re[a]-xr;im[b]=im[a]-xi;re[a]+=xr;im[a]+=xi;const nr=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=nr}}}
  const out=new Float32Array(n/2);for(let i=0;i<n/2;i++)out[i]=re[i]*re[i]+im[i]*im[i];return out;
}
/** Fundamental of a voiced block by normalised autocorrelation, 80 to 400 Hz; 0 when the block is not clearly voiced. */
function pitchHz(block:Float32Array,rate:number):number {
  const min=Math.floor(rate/400),max=Math.min(block.length>>1,Math.ceil(rate/80));let energy=0;for(let i=0;i<block.length;i++)energy+=block[i]*block[i];if(energy<=1e-9)return 0;
  let best=0,lag=0;for(let l=min;l<=max;l++){let sum=0;for(let i=0;i+l<block.length;i+=2)sum+=block[i]*block[i+l];const score=2*sum/energy;if(score>best){best=score;lag=l}}
  return best>=0.55&&lag?rate/lag:0;
}
const median=(values:number[])=>{if(!values.length)return 0;const s=[...values].sort((a,b)=>a-b);return s[s.length>>1]};

export function createAudioExcitement(options:ExcitementOptions) {
  const rate=options.rate??16000;
  let first:number|undefined,base:number|undefined,short:number|undefined,whistleRun=0,lastWhistle=-Infinity,cooldownUntil=-Infinity;
  let quietSince:number|undefined;
  let pitches:{at:number;hz:number}[]=[],basePitch=0,pitchChecked=-Infinity;
  let voiceLevels:{at:number;db:number}[]=[],voiceBase:number|undefined;
  let rising:{since:number;last:number}|undefined,surge:{start:number;last:number;level:number;pitch:number}|undefined,events=0,whistles=0;
  const close=(endMs:number,endedBy:ExcitementEvent['endedBy'])=>{
    const s=surge!;surge=undefined;rising=undefined;quietSince=undefined;cooldownUntil=endMs+COOLDOWN_MS;events++;
    try{options.onEvent({startMs:Math.round(s.start),endMs:Math.round(Math.max(endMs,s.start+1)),levelRiseDb:Math.round(s.level*10)/10,pitchRise:Math.round(s.pitch*100)/100,endedBy})}catch{/* The listener is an observer. */}
  };
  return {
    /** One block of mono samples and its time in the programme, in milliseconds. Blocks of a power-of-two length. */
    push(block:Float32Array,startMs:number){
      const n=block.length;if(!(block instanceof Float32Array)||n<256||(n&(n-1))!==0||!Number.isFinite(startMs))return;
      const ms=n/rate*1000,at=startMs+ms;first??=startMs;
      let sum=0;for(let i=0;i<n;i++)sum+=block[i]*block[i];const db=10*Math.log10(sum/n+1e-12);
      if(db<SILENCE_DB){
        whistleRun=0;
        if(surge&&at-surge.last>=CLOSE_MS)close(surge.last,'quiet');
        if(!surge){quietSince??=startMs;if(at-quietSince>=REARM_QUIET_MS)cooldownUntil=-Infinity;}
        return;
      }
      short=short===undefined?db:short+(db-short)*Math.min(1,ms/SHORT_TAU_MS);
      // The baseline follows the programme's ordinary level and stands still while something is happening.
      if(base===undefined)base=db;else if(!surge&&!rising&&at>=cooldownUntil)base+=(db-base)*Math.min(1,ms/BASE_TAU_MS);
      const spectrum=fftMagnitudes(block),hz=rate/n,lo=Math.round(WHISTLE_LOW_HZ/hz),hi=Math.min(spectrum.length-3,Math.round(WHISTLE_HIGH_HZ/hz));
      let total=0,peak=lo;for(let i=Math.round(300/hz);i<spectrum.length;i++)total+=spectrum[i];for(let i=lo;i<=hi;i++)if(spectrum[i]>spectrum[peak])peak=i;
      let narrow=0;for(let i=peak-2;i<=peak+2;i++)narrow+=spectrum[i]??0;
      const whistle=total>0&&narrow/total>=WHISTLE_SHARE&&db>=base-10;whistleRun=whistle?whistleRun+1:0;
      const blown=whistleRun===WHISTLE_BLOCKS&&at-lastWhistle>3000;if(blown){lastWhistle=at;whistles++}
      const voiced=whistle?0:pitchHz(block,rate);if(voiced){pitches.push({at,hz:voiced});}
      // A returning voice should be compared with previous speech, not with a quiet
      // crowd bed. Seed the first voiced block; hold this reference during a surge.
      voiceLevels=voiceLevels.filter(v=>at-v.at<=60_000);
      if(voiced&&!surge&&!rising){voiceLevels.push({at,db});if(voiceBase===undefined)voiceBase=db;}

      if(at-pitchChecked>=1000){pitchChecked=at;pitches=pitches.filter(p=>at-p.at<=60_000);if(!surge&&!rising){const old=pitches.filter(p=>at-p.at>3000).map(p=>p.hz);if(old.length>=12)basePitch=median(old);if(voiceLevels.length>=8)voiceBase=median(voiceLevels.map(v=>v.db))}}
      const recent=pitches.filter(p=>at-p.at<=2000).map(p=>p.hz),pitchRise=basePitch&&recent.length>=5?median(recent)/basePitch:1;
      if(at-first<WARM_UP_MS)return;
      const reference=voiced&&voiceBase!==undefined?Math.max(base,voiceBase):base;
      const rise=short-reference,hot=rise>=RISE_DB||(pitchRise>=PITCH_RISE&&rise>=RISE_WITH_PITCH_DB);
      if(surge){
        if(hot){surge.last=at;surge.level=Math.max(surge.level,rise);surge.pitch=Math.max(surge.pitch,pitchRise)}
        if(blown&&at-surge.start>=OPEN_MS)close(at,'whistle');
        else if(at-surge.start>=MAX_MS)close(at,'length');
        else if(at-surge.last>=CLOSE_MS)close(surge.last,'quiet');
        return;
      }
      if(at<cooldownUntil){
        // One sustained roar stays one event, but a genuine return to the
        // learned level lets us hear the next reaction during live play.
        quietSince=rise<=RISE_WITH_PITCH_DB?quietSince??startMs:undefined;
        if(quietSince===undefined||at-quietSince<REARM_QUIET_MS)return;
        cooldownUntil=-Infinity;
      }
      if(hot){rising=rising?{since:rising.since,last:at}:{since:startMs,last:at};if(at-rising.since>=OPEN_MS)surge={start:rising.since,last:at,level:rise,pitch:pitchRise}}
      else if(rising&&at-rising.last>GAP_MS)rising=undefined;
    },
    reset(){first=base=short=quietSince=undefined;whistleRun=0;lastWhistle=cooldownUntil=pitchChecked=-Infinity;pitches=[];voiceLevels=[];voiceBase=undefined;basePitch=0;rising=surge=undefined},
    stats(){return {events,whistles,surging:!!surge,baseDb:base===undefined?null:Math.round(base*10)/10,basePitchHz:Math.round(basePitch)}},
  };
}
