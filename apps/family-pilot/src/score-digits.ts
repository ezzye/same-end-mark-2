// A separate on-device check of the two digit shapes on a light, four-field
// board. Only corroborates a complete, high-confidence reading for the video
// vote. Never supplies team names, a displayed score or a match report.
type Panel = Pick<ImageData,'data'|'width'|'height'>;
type Shape = {density:Float32Array;aspect:number};
const COLS=8, ROWS=12;

function shape(image:Panel,left:number,right:number,top:number,bottom:number):Shape|undefined{
 const {width,data}=image;
 let l=right,r=left,t=bottom,b=top;
 const ink=(x:number,y:number)=>{
  const i=4*(y*width+x);
  return data[i]*3+data[i+1]*6+data[i+2]<1430;
 };
 for(let y=top;y<bottom;y++)for(let x=left;x<right;x++)if(ink(x,y)){
  if(x<l)l=x;if(x>r)r=x;if(y<t)t=y;if(y>b)b=y;
 }
 const w=r-l+1,h=b-t+1;
 if(l<=left||r+1>=right||t<=top||b+1>=bottom||h<10||w<3||w/h<.2||w/h>1.05||h<(bottom-top)*.36)return;
 const density=new Float32Array(COLS*ROWS);
 // Average the original glyph, independent of the full-line OCR binarisation.
 const totals=new Uint16Array(COLS*ROWS);
 for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){
  const i=Math.floor((y-t+.5)*ROWS/h)*COLS+Math.floor((x-l+.5)*COLS/w);
  totals[i]++;if(ink(x,y))density[i]++;
 }
 for(let i=0;i<density.length;i++)density[i]/=Math.max(1,totals[i]);
 return {density,aspect:w/h};
}

let patterns:Shape[][]|undefined;
function digitShapes(){
 if(patterns)return patterns;
 const canvas=document.createElement('canvas');
 canvas.width=64;canvas.height=64;
 const c=canvas.getContext('2d',{willReadFrequently:true});
 if(!c)return;
 const result:Shape[][]=Array.from({length:10},()=>[]);
 for(const family of ['sans-serif','system-ui','monospace'])for(const weight of [600,900]){
  c.font=weight+' 52px '+family;
  c.textAlign='center';c.textBaseline='middle';
  for(let n=0;n<10;n++){
   c.fillStyle='white';c.fillRect(0,0,64,64);
   c.fillStyle='black';c.fillText(String(n),32,32);
   const s=shape(c.getImageData(0,0,64,64),0,64,0,64);
   if(s)result[n].push(s);
  }
 }
 if(result.some(set=>!set.length))return;
 patterns=result;
 return patterns;
}

function matches(glyph:Shape,n:number,bank:Shape[][]){
 const distances=bank.map(templates=>Math.min(...templates.map(sample=>{
  let error=0;
  for(let i=0;i<glyph.density.length;i++)error+=(sample.density[i]-glyph.density[i])**2;
  return error/glyph.density.length+.18*(sample.aspect-glyph.aspect)**2;
 })));
 return distances[n]<=.12&&distances.every((d,i)=>i===n||d-distances[n]>=.009);
}

export function corroborateDigits(image:Panel,home:number,away:number):boolean{
 const {width:w,height:h}=image;
 if(w*h>120_000||w<120||h<30||w/h<3.5||w/h>6.5||
   ![home,away].every(n=>Number.isInteger(n)&&n>=0&&n<=9))return false;
 const field=(x:number,right:number)=>shape(image,Math.round(x*w),Math.round(right*w),Math.round(.15*h),Math.round(.85*h));
 const a=field(.335,.485),b=field(.515,.665);
 // Some boards position the two score cells a little to one side.
 // Keep the halves disjoint and require empty margins on both digits.
 const left=a??field(.32,.5),right=b??field(.5,.68);
 if(!left||!right)return false;
 try{
  const bank=digitShapes();
  return !!bank&&matches(left,home,bank)&&matches(right,away,bank);
 }catch{
  // An unavailable canvas or blocked pixel read must not stop ordinary OCR.
  return false;
 }
}
