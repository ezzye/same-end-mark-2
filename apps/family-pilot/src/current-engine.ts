import type {PeerEngine} from './contracts';

export type ObjectEngine=Pick<PeerEngine,'put'|'fetch'|'bulkClock'>;

/**
 * Object transfer through whichever peer engine the room has now. A room replaces its engine when it reconnects, so
 * anything that outlives one connection must ask for the engine each time and never hold on to the first one.
 */
export function currentEngine(read:()=>PeerEngine|undefined):ObjectEngine {
  const engine=()=>{
    const now=read();
    if(!now)throw Error('The room is reconnecting.');
    return now;
  };
  return {
    get bulkClock(){return read()?.bulkClock;},
    put:input=>engine().put(input),
    fetch:(...request)=>engine().fetch(...request),
  };
}
