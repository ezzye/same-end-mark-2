// Wait for a received post's copy advertisement before requesting its bytes.
// The post must still become locally playable; visibility of metadata is not
// evidence that a peer has supplied the selected clip.
export async function prepareCapturedPost({read,clickGet,wait,now=Date.now,deadlineMs=60000,pollMs=150}){
 const started=now();let requested=false,last;
 while(now()-started<deadlineMs){
  last=await read();
  if(last.playVisible&&last.playEnabled)return {requested};
  if(!requested&&last.getVisible&&last.getEnabled){await clickGet();requested=true;continue}
  await wait(Math.min(pollMs,Math.max(1,deadlineMs-(now()-started))));
 }
 const error=Error('Post did not become playable within the preparation deadline');error.preparation={requested,last};throw error;
}
