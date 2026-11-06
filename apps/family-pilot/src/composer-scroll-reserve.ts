/** Keep enough downstream document height to avoid clamping a visible editing field. */
export function createComposerScrollReserve(inputs:readonly HTMLElement[],rail:HTMLElement){
 const doc=inputs[0]?.ownerDocument,view=doc?.defaultView;
 let saved='',active=false,floor=0,generation=0;
 const clear=()=>{generation++;if(active)rail.style.minHeight=saved;active=false;floor=0};
 const update=()=>{
  const input=inputs.find(field=>doc?.activeElement===field);
  if(!view||!input||!rail.style){clear();return}
  const field=input.getBoundingClientRect(),bounds=rail.getBoundingClientRect(),height=view.innerHeight;
  if(!Number.isFinite(height)||height<=0||field.height<=0||field.top<0||field.bottom>height||bounds.top<field.bottom||bounds.height<=0){clear();return}
  if(!active){saved=rail.style.minHeight;active=true}
  floor=Math.max(floor,Math.min(bounds.height,height));
  rail.style.minHeight=`${floor}px`;
 };
 for(const input of inputs){input.addEventListener('focus',update);input.addEventListener('input',update);input.addEventListener('blur',clear)}
 view?.addEventListener('scroll',update,{passive:true});
 view?.addEventListener('resize',()=>{clear();const expected=generation;view.requestAnimationFrame(()=>{if(generation===expected)update()})},{passive:true});
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(active)update()}):undefined;
 observer?.observe(rail);
 return {clear};
}
