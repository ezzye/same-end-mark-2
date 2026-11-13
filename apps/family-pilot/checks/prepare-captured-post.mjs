// Each operation is bounded, including a read/click that never settles.
export async function prepareCapturedPost({read,clickGet,wait,now=Date.now,deadlineMs=60000,pollMs=150}){
 const started=now();let requested=false,last;
 const step=async fn=>{const left=deadlineMs-(now()-started);if(left<=0)throw Error('Post preparation deadline reached');let timer;try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Post preparation deadline reached')),left)})])}finally{clearTimeout(timer)}};
 try{while(now()-started<deadlineMs){last=await step(read);if(last.playVisible&&last.playEnabled)return {requested};if(!requested&&last.getVisible&&last.getEnabled){await step(clickGet);requested=true;continue}await step(()=>wait(Math.min(pollMs,Math.max(1,deadlineMs-(now()-started)))))}throw Error('Post did not become playable within the preparation deadline')}catch(error){error.preparation={requested,last};throw error}
}
