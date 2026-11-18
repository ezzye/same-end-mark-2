import {isUsableProgrammeCueText} from './programme-event-fusion';

type Reading = {text:string; confidence:number; reliable?:string};
export type ProgrammeCueText = {kind:'subtitle'|'graphic';text:string};

/** Captured pixels are the only source of subtitles when sharing another tab, window or screen. */
export async function cropProgrammeSubtitle(frame:ImageBitmap, region:'lower'|'upper'|'raised'='lower'):Promise<Blob|undefined> {
  if(frame.width<400||frame.height<225)return;
  const upper=region==='upper';
  const raised=region==='raised';
  const x=Math.round(frame.width*(region==='lower'?.12:.08));
  const y=Math.round(frame.height*(upper?.11:raised?.55:.72));
  const width=upper?Math.round(frame.width*.67):frame.width-2*x;
  const height=Math.round(frame.height*(upper?.19:raised?.42:.25));
  const canvas=document.createElement('canvas');
  const scale=Math.min(2.4,1440/width);
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  // Cover both the lower third and the area immediately above it, where captions
  // may be raised to clear other graphics; exclude the outer capture margins.
  // Upscale small caption fonts without reading the address bar or other tabs.
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(frame,x,y,width,height,0,0,canvas.width,canvas.height);
  return new Promise(resolve=>canvas.toBlob(blob=>resolve(blob??undefined),'image/png'));
}

/** Reuse the existing worker. Keep only cue-bearing visual lines and avoid counting the same pixels twice. */
export function programmeCueText(subtitle:Reading|undefined, graphics:Reading[], upperSubtitle?:Reading):ProgrammeCueText[] {
  const cues:ProgrammeCueText[]=[];
  const words=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  function add(reading:Reading,kind:ProgrammeCueText['kind']) {
    if(reading.text.length>4_000)return;
    const raw=reading.confidence>=53?reading.text:reading.reliable;
    const lines=raw?.split('\n').map(t=>t.replace(/\s+/g,' ').trim()).filter(Boolean)??[];
    for(let i=0;i<lines.length&&cues.length<12;i++){
      const line=lines[i];
      const text=isUsableProgrammeCueText(line,kind)?line:lines[i+1]&&isUsableProgrammeCueText(line+' '+lines[i+1],kind)?line+' '+lines[++i]:'';
      if(!text || cues.some(c=>words(c.text)===words(text) ||
        (kind==='graphic'&&c.kind==='subtitle'&&words(text).length>=12&&words(c.text).includes(words(text)))))continue;
      cues.push({kind,text});
    }
  }
  if(subtitle)add(subtitle,'subtitle');
  if(upperSubtitle)add(upperSubtitle,'subtitle');
  for(const graphic of graphics)add(graphic,'graphic');
  return cues;
}
