/**
 * A network on a made-up clock. Each person sends one part at a time at their own speed; a part can be made to
 * fail or to hang. Time moves only when everything that can run has run, so results are exact and repeatable.
 */
export function network(people){
  let t=0;const events=[];
  const at=(ms,run)=>{const e={t:t+ms,run};events.push(e);return ()=>{const i=events.indexOf(e);if(i>=0)events.splice(i,1);};};
  const free=new Map();
  const world={now:()=>t,timer:at,log:[],
    fetch(peer,part){
      const p=people[peer];
      return new Promise((ok,no)=>{
        const begin=Math.max(t,free.get(peer)??0),ms=p.ms(part,begin);
        if(p.gone!==undefined&&begin+Math.min(ms,1e9)>p.gone){at(Math.max(0,p.gone-t),()=>no(Error('left')));free.set(peer,Infinity);return;}
        if(ms===Infinity){at(p.timeout??12000,()=>no(Error('timed out')));free.set(peer,begin+(p.timeout??12000));return;}
        free.set(peer,begin+ms);
        at(begin+ms-t,()=>{world.log.push([peer,part,t]);(p.bad?.(part)?no(Error('bad')):ok(peer+':'+part));});
      });
    },
    async run(work){
      let done=false,result;work.then(r=>{done=true;result=r;});
      for(;;){
        for(let i=0;i<50;i++)await Promise.resolve();
        if(done)return {result,ms:t};
        events.sort((a,b)=>a.t-b.t);const e=events.shift();
        if(!e)throw Error('stuck at '+t);
        t=Math.max(t,e.t);e.run();
      }
    }};
  return world;
}
