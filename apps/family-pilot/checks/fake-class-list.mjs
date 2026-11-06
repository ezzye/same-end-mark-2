/** Small DOMTokenList stand-in for isolated app fixtures. */
export function fakeClassList(){
 const tokens=new Set();
 return {
  add(...names){for(const name of names)tokens.add(name)},
  remove(...names){for(const name of names)tokens.delete(name)},
  contains(name){return tokens.has(name)},
  toggle(name,force){const enabled=force===undefined?!tokens.has(name):Boolean(force);if(enabled)tokens.add(name);else tokens.delete(name);return enabled},
 };
}
