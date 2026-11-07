import {selectDirectorCards,type DirectorCandidate,type DirectorChoice} from './stream-director-policy';

type Options={candidates:()=>readonly DirectorCandidate[];present:(choice:DirectorChoice)=>boolean;valid:(choice:DirectorChoice)=>boolean;released:()=>void;now?:()=>number};
/** A bounded interlude. User input cancels movement, never pauses playback. */
export function createStreamDirector(options:Options){
 const now=options.now||(()=>performance.now());
 const seen=new Set<string>();
 let deadline=0, active=false;
 let generation=0, timer:ReturnType<typeof setTimeout>|undefined, queue:DirectorChoice[]=[], current:DirectorChoice|undefined, armed=true;
 function finish(){
  if(!active)return;active=false;
  generation++;if(timer!==undefined)clearTimeout(timer);timer=undefined;queue=[];current=undefined;options.released();
 }
 function next(stamp:number){
  if(stamp!==generation)return;
  current=undefined;
  if(now()>=deadline){finish();return}
  while(queue.length){
   const choice=queue.shift()!;
   if(!options.valid(choice))continue;
   current=choice;
   if(!options.present(choice)){current=undefined;continue}
   if(stamp!==generation||!active)return;
   seen.add(choice.key);if(seen.size>200)seen.delete(seen.values().next().value!);
   const until=Math.min(deadline,now()+choice.dwellMs);
   const check=()=>{
    timer=undefined;if(stamp!==generation||!active)return;
    if(!options.valid(choice)||now()>=until){next(stamp);return}
    timer=setTimeout(check,Math.min(500,until-now()));
   };
   timer=setTimeout(check,Math.min(500,Math.max(0,until-now())));
   return;
  }
  finish();
 }
 return {
  start(){if(!armed||active)return;queue=selectDirectorCards(options.candidates().filter(candidate=>!seen.has(candidate.key)));if(!queue.length)return;active=true;deadline=now()+32000;next(++generation)},
  cancel(){finish()},
  veto(){armed=false;finish()},
  rearm(){armed=true},
  sourceChanged(){finish();seen.clear()},
  reset(){armed=true;finish();seen.clear()},
  revalidate(){if(current&&!options.valid(current)){if(timer!==undefined)clearTimeout(timer);timer=undefined;next(generation)}},
  get waiting(){return !!current||queue.length>0},
  get armed(){return armed},
 };
}
