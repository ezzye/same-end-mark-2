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
