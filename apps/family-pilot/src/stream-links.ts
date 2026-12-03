// Who this person exchanges the stream with (ADR-126). Everyone in the room sorts the same list of people and
// takes those nearest to themselves in it, so two neighbours always agree that they are neighbours and no device
// serves more people than it should.

export function ringNeighbours(o:{selfId:string;peers:Iterable<string>;limit:number;isHost:(id:string)=>boolean;
  /** A viewer always keeps the sharer if it can reach them: whoever holds the last link to the sharer feeds the rest of the ring. */
  keepHost:boolean}):string[]{
  const others=[...o.peers],sorted=[...others,o.selfId].sort(),index=sorted.indexOf(o.selfId);
  const count=Math.min(others.length,o.limit),links:string[]=[];
  for(let n=1;links.length<count;n++){
    for(const offset of [n,-n]){
      const id=sorted[(index+offset+sorted.length)%sorted.length];
      if(id!==o.selfId&&!links.includes(id))links.push(id);
      if(links.length===count)break;
    }
  }
  if(o.keepHost&&links.length&&!links.some(o.isHost)){
    const source=sorted.find(id=>id!==o.selfId&&o.isHost(id));
    if(source)links[links.length-1]=source;
  }
  return links;
}
