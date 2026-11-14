/** Open the picker in the click's activation, before any room/network work. */
export async function shareTabAndCreateRoom({choose,current,create,attach}:{choose:()=>Promise<MediaStream>;current:()=>boolean;create:()=>Promise<unknown>;attach:(stream:MediaStream)=>void}){
 const stream=await choose();let transferred=false;
 try{
  if(!current())throw new DOMException('Room creation cancelled','AbortError');
  if(!stream.getVideoTracks().some(track=>track.readyState==='live'))throw Error('Tab sharing ended. Choose a tab again.');
  await create();
  if(!stream.getVideoTracks().some(track=>track.readyState==='live'))throw Error('Tab sharing ended before the room was ready. Choose a tab again in your room.');
  attach(stream);transferred=true;
 }finally{if(!transferred)for(const track of stream.getTracks())track.stop();}
}


export function roomCreationError(status:number, data:{error?:string; reasons?:unknown; retryAt?:unknown}) {
 const limits = Array.isArray(data.reasons) ? data.reasons : [];
 if (status === 429 && limits.includes('address-day') && typeof data.retryAt === 'string') {
  const date = new Date(data.retryAt);
  if (Number.isFinite(date.getTime())) {
   const format = new Intl.DateTimeFormat(undefined, {day:'numeric', month:'short', hour:'numeric', minute:'2-digit', timeZoneName:'short'});
   return new Error(`This internet connection has reached its daily limit for new rooms. Try again after ${format.format(date)}. You can still use a room that’s already open.`);
  }
 }
 return new Error(data.error || 'Could not create the room. Please try again.');
}
