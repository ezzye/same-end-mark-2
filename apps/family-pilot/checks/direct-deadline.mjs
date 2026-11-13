import {writeFile,rename,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
export async function withDeadline(promise,ms,label='operation'){
 if(!Number.isFinite(ms)||ms<=0)throw Error('Invalid deadline');let timer;
 try{return await Promise.race([Promise.resolve(promise),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' deadline exceeded')),ms)})])}finally{clearTimeout(timer)}
}
// Preserve the initial failed marker if writing the final report fails part way.
export async function replaceReport(path,value,{write=writeFile,move=rename,remove=unlink}={}){
 const temporary=path+'.'+randomUUID()+'.tmp';try{await write(temporary,JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});await move(temporary,path)}finally{await remove(temporary).catch(()=>{})}
}
