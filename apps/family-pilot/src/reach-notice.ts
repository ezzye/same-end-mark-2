/**
 * Decides when trouble sending room updates is worth telling the person about.
 *
 * A full or slow send queue is ordinary: a newcomer is being caught up, a file is going through, or someone's tab is
 * in the background. The parts of the room that queued the updates already send them again. So one failure says
 * nothing. Only when nothing at all has reached a person for `graceMs` is that person shown as hard to reach, and
 * the notice goes by itself as soon as anything reaches them, or they leave.
 */
export const reachCopy={
  trouble:(people:number)=>people===1
    ?'Having trouble reaching 1 person. Their page may be asleep or on a weak connection. Updates will resume by themselves.'
    :`Having trouble reaching ${people} people. Their pages may be asleep or on a weak connection. Updates will resume by themselves.`,
} as const;

export function createReachNotice(o:{show:(words:string)=>void;now:()=>number;graceMs?:number}) {
  const grace=o.graceMs??20_000,since=new Map<string,{first:number;last:number}>();
  let shown='';
  function update(){
    const time=o.now();
    const people=[...since.values()].filter(run=>time-run.first>=grace).length;
    const words=people?reachCopy.trouble(people):'';
    if(words!==shown){shown=words;o.show(words);}
  }
  return {
    /** An update for this person was dropped unsent. */
    failed(peer:string){
      const time=o.now(),run=since.get(peer);
      // A failure long after the last one starts a new count: a quiet hour is not an hour of trouble.
      if(!run||time-run.last>grace*3)since.set(peer,{first:time,last:time});
      else run.last=time;
      update();
    },
    /** Something reached this person's connection. */
    delivered(peer:string){if(since.delete(peer))update();},
    /** This person left. */
    forget(peer:string){if(since.delete(peer))update();},
    /** The room was left or replaced. */
    reset(){since.clear();update();},
    troubled:()=>since.size,
  };
}
