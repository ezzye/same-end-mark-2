import {validateClipJpeg} from './clip-jpeg';
import {describeDramaFrame, DRAMA_SAMPLE_SIZE} from './drama-scene';

export const PROGRAMME_STILL_TARGET_BYTES = 32 * 1024;

export type ProgrammeStillImage = {bytes:Uint8Array; width:number; height:number};
export type ProgrammeStillFrame = {
  rgb:Uint8Array;
  detail:number;
  encode:(current:()=>boolean)=>Promise<ProgrammeStillImage|undefined>;
};

const {width:sampleWidth,height:sampleHeight}=DRAMA_SAMPLE_SIZE;
const encodes = [
  {width:544,height:306,quality:.72},
  {width:432,height:243,quality:.62},
  {width:320,height:180,quality:.50},
];

export function programmeStillDifference(a:Uint8Array,b:Uint8Array) {
  let difference=0;
  for(let i=0;i<a.length;i++) difference+=Math.abs(a[i]-b[i]);
  return difference/(a.length*255);
}

/** Use brightness spread, edges and spatial activity to weed out blank frames
 * and common flat slates. No subject or scene identity is inferred from pixels. */
export function programmeStillFingerprint(pixels:Uint8ClampedArray) {
  const {rgb,dark,titleLike}=describeDramaFrame(pixels);
  if(dark||titleLike)return;
  const shades=new Uint16Array(16);
  const activeTiles=new Set<number>();
  let edgeTotal=0;
  for(let y=1;y<sampleHeight;y++){
    for(let x=1;x<sampleWidth;x++){
      const i=(y*sampleWidth+x)*3;
      const brightness=(rgb[i]*54+rgb[i+1]*183+rgb[i+2]*19)>>8;
      shades[brightness>>4]++;
      let edge=0;
      for(let c=0;c<3;c++)edge+=Math.abs(rgb[i+c]-rgb[i-3+c])+Math.abs(rgb[i+c]-rgb[i-sampleWidth*3+c]);
      edgeTotal+=edge;
      if(edge>108)activeTiles.add(Math.floor(y/6)*5+Math.floor(x/8));
    }
  }
  const area=(sampleWidth-1)*(sampleHeight-1);
  const detail=edgeTotal/(area*6*255);
  if(Math.max(...shades)>area*.88||activeTiles.size<5||detail<.016)return;
  return {rgb,detail};
}

function stillSize(sourceWidth:number,sourceHeight:number,limit:typeof encodes[number]) {
  const scale=Math.min(1,limit.width/sourceWidth,limit.height/sourceHeight);
  return {width:Math.max(1,Math.round(sourceWidth*scale)),height:Math.max(1,Math.round(sourceHeight*scale))};
}

/** Read only the video track already selected in the browser picker. Only a
 * small canvas and fingerprint survive the immediate ImageBitmap close. */
export function openProgrammeStillSampler(track:MediaStreamTrack) {
  if(typeof ImageCapture!=='function'||typeof OffscreenCanvas!=='function')return;
  const source=new ImageCapture(track) as ImageCapture & {grabFrame?:()=>Promise<ImageBitmap>};
  const grab=source.grabFrame?.bind(source);
  if(!grab)return;
  const preview=new OffscreenCanvas(sampleWidth,sampleHeight);
  const previewContext=preview.getContext('2d',{willReadFrequently:true});
  if(!previewContext)return;
  return async (current:()=>boolean):Promise<ProgrammeStillFrame|undefined>=>{
    if(!current())return;
    const bitmap=await grab();
    try{
      if(!current()||bitmap.width<120||bitmap.height<72)return;
      previewContext.drawImage(bitmap,0,0,sampleWidth,sampleHeight);
      const fingerprint=programmeStillFingerprint(previewContext.getImageData(0,0,sampleWidth,sampleHeight).data);
      if(!fingerprint)return;
      const sourceWidth=bitmap.width,sourceHeight=bitmap.height;
      const first=stillSize(sourceWidth,sourceHeight,encodes[0]);
      const canvas=new OffscreenCanvas(first.width,first.height);
      const ctx=canvas.getContext('2d');
      if(!ctx)return;
      ctx.drawImage(bitmap,0,0,first.width,first.height);
      return {...fingerprint,async encode(current){
        for(const [index,limit] of encodes.entries()){
          if(!current())return;
          const {width,height}=stillSize(sourceWidth,sourceHeight,limit);
          const target=index===0?canvas:new OffscreenCanvas(width,height);
          if(index!==0){
            const output=target.getContext('2d');
            if(!output)return;
            output.drawImage(canvas,0,0,width,height);
          }
          const blob=await target.convertToBlob({type:'image/jpeg',quality:limit.quality});
          if(!current())return;
          if(blob.size>PROGRAMME_STILL_TARGET_BYTES)continue;
          const bytes=new Uint8Array(await blob.arrayBuffer());
          if(!current())return;
          validateClipJpeg(bytes,{width,height});
          return {bytes,width,height};
        }
        return;
      }};
    }finally{bitmap.close()}
  };
}
