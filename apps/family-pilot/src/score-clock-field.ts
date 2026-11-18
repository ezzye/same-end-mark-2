// Tiny, light-on-dark time displays sometimes sit immediately beside a pale
// score ribbon. Look for separated characters on the very same line and frame.
import type { ScoreStripBox } from './score-strip';

type Pixels = Pick<ImageData,'width'|'height'|'data'>;
export type ClockSide = 'before' | 'after';

export function adjacentClockBox(pixels: Pixels, ribbon: ScoreStripBox, side: ClockSide): ScoreStripBox | undefined {
 const h = ribbon.height;
 if (h < 10 || h > 72) return;
 const edge = side === 'before' ? ribbon.x : ribbon.x + ribbon.width;
 const left = Math.max(0, Math.ceil(edge + (side === 'before' ? -3.2 : 0.12) * h));
 const right = Math.min(pixels.width, Math.floor(edge + (side === 'before' ? -0.12 : 3.2) * h));
 const top = Math.max(0, Math.ceil(ribbon.y + 0.18 * h));
 const bottom = Math.min(pixels.height, Math.floor(ribbon.y + 0.82 * h));
 // Search from the score outwards. A wide gap terminates the field, so
 // lettering on an advertising board behind the clock stays outside its crop.
 const step = side === 'before' ? -1 : 1;
 const firstColumn = step < 0 ? right - 1 : left;
 let nearest = -1, furthest = -1, groups = 0, ink = 0;
 for (let x = firstColumn; x >= left && x < right; x += step) {
  if (furthest >= 0 && Math.abs(x - furthest) > Math.max(3,h * 0.27)) break;
  let strokes = 0;
  for (let y = top; y < bottom; y++) {
   const i = 4 * (y * pixels.width + x);
   const min = Math.min(pixels.data[i], pixels.data[i+1], pixels.data[i+2]);
   const max = Math.max(pixels.data[i], pixels.data[i+1], pixels.data[i+2]);
   if (min > 150 && max - min < 65) strokes++;
  }
  if (strokes < 2) continue;
  ink += strokes;
  if (nearest < 0 || x !== furthest + step) groups++;
  if (nearest < 0) nearest = x;
  furthest = x;
 }
 const start = Math.min(nearest,furthest), width = Math.abs(nearest-furthest)+1;
 if (groups < 4 || groups > 6 || width < h || width > 2.7*h ||
     start <= left || start+width >= right || ink > 0.48 * width * (bottom-top)) return;
 let dark = 0;
 for (let y=top; y<bottom; y++) for (let x=start; x<start+width; x++) {
  const i=4*(y*pixels.width+x);
  if (Math.max(pixels.data[i],pixels.data[i+1],pixels.data[i+2]) < 155) dark++;
 }
 if (dark < 0.46 * width * (bottom-top)) return;
 return {x:start-2,y:top-2,width:width+4,height:bottom-top+4};
}

// Preserve sharp edges in the original-resolution crop, with a light margin
// for the recogniser. Only this small field is converted to monochrome.
export function cropClockField(frame: ImageBitmap, box: ScoreStripBox, xScale: number, yScale: number, bandY: number) {
 const canvas = document.createElement('canvas');
 const w = box.width * 4, h = box.height * 4, pad = 12;
 canvas.width = w + pad * 2;
 canvas.height = h + pad * 2;
 const ctx = canvas.getContext('2d', {willReadFrequently:true});
 if (!ctx) return;
 ctx.fillStyle = 'white';
 ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.imageSmoothingQuality = 'high';
 ctx.drawImage(frame,box.x*xScale,bandY+box.y*yScale,box.width*xScale,box.height*yScale,pad,pad,w,h);
 const pixels = ctx.getImageData(pad,pad,w,h);
 for (let i = 0; i < pixels.data.length; i += 4) {
  const brightness = Math.min(pixels.data[i],pixels.data[i+1],pixels.data[i+2]);
  const gray = 255 - Math.min(255,Math.max(0,(brightness - 100) * 2.5));
  pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = gray;
 }
 ctx.putImageData(pixels,pad,pad);
 return canvas;
}

// A small slant can make broadcast digits resemble letters. Normalise the
// shape for a second read only when the original crop is inconclusive.
export async function readAdjacentClock(blob: Blob, recognise: (image: Blob) => Promise<{text:string;confidence:number}>, current: () => boolean) {
 const original=await recognise(blob);
 const clock=recognisedClockField(original);
 if (clock || !current()) return clock;
 const image=await createImageBitmap(blob);
 try {
  const canvas=document.createElement('canvas');
  canvas.width=image.width;
  canvas.height=image.height;
  const ctx=canvas.getContext('2d');
  if (!ctx || !current()) return;
  ctx.fillStyle='white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.transform(1,0,-0.13,1,canvas.height*0.065,0);
  ctx.drawImage(image,0,0);
  const adjusted=await new Promise<Blob|null>(done=>canvas.toBlob(done,'image/png'));
  if (!adjusted || !current()) return;
  const second=recognisedClockField(await recognise(adjusted));
  const originalValue=parseField(original.text);
  if (!originalValue || second===originalValue) return second;
 } finally { image.close(); }
}

function parseField(text: string) {
 const match=/^(\d{1,3}):([0-5]\d)$/.exec(text.trim());
 if (match && Number(match[1])<=150) return Number(match[1])+':'+match[2];
}

export function recognisedClockField(result: {text:string;confidence:number}) {
 if (result.confidence>=70) return parseField(result.text);
}
