/** Append only ordered, independently verified MP4 objects. The owner retains
 * responsibility for the media element and revoking the returned URL. */
export function createClipProgressiveSource(mime:string,duration:number,onFailure:()=>void){
 if(typeof MediaSource==='undefined'||!MediaSource.isTypeSupported(mime))return undefined;
 let source:MediaSource,url:string;
 try{source=new MediaSource();url=URL.createObjectURL(source)}catch{return undefined}
 let buffer:SourceBuffer|undefined,closed=false,failed=false,complete=false;const queue:Uint8Array[]=[];
 const fail=()=>{if(closed||failed)return;failed=true;onFailure()};
 const pump=()=>{if(closed||failed||!buffer||buffer.updating)return;try{const next=queue.shift();if(next){buffer.appendBuffer(next as BufferSource);return}if(complete&&source.readyState==='open')source.endOfStream()}catch{fail()}};
 const open=()=>{if(closed)return;try{buffer=source.addSourceBuffer(mime);buffer.addEventListener('updateend',pump);buffer.addEventListener('error',fail);if(Number.isFinite(duration)&&duration>0)source.duration=duration;pump()}catch{fail()}};
 source.addEventListener('sourceopen',open,{once:true});source.addEventListener('sourceclose',()=>{if(!closed&&source.readyState==='closed')fail()});
 return {url,fail,append(bytes:Uint8Array){if(!closed&&!failed){queue.push(bytes);pump()}},finish(){complete=true;pump()},close(){if(closed)return;closed=true;queue.length=0;if(buffer){buffer.removeEventListener('updateend',pump);buffer.removeEventListener('error',fail);try{if(buffer.updating)buffer.abort()}catch{}}}};
}
