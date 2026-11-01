// Browser hints provide a convenience default, not a capability or identity check.
function read(object:unknown,key:string):unknown {
  try {
    if ((typeof object!=='object' || object===null) && typeof object!=='function') return undefined;
    return (object as Record<string,unknown>)[key];
  } catch { return undefined; }
}

export function defaultForwarding(hints:unknown):boolean {
  if (read(read(hints,'connection'),'saveData')===true) return false;
  const agent=read(hints,'userAgent');
  if (typeof agent!=='string' || agent.length>1024) return true;
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet|Kindle|Silk/i.test(agent)) return false;
  const touches=read(hints,'maxTouchPoints');
  if (/Macintosh/i.test(agent) && typeof touches==='number' && Number.isSafeInteger(touches) && touches>1 && touches<=100) return false;
  return true;
}
