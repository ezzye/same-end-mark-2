type View = 'entry'|'board'|'room';
type Theme = 'auto'|'light'|'dark';
const VISITED='same-end-participated-v1', THEME='same-end-theme-v1';
function read(key:string){try{return localStorage.getItem(key)}catch{return null}}
function write(key:string,value:string){try{localStorage.setItem(key,value)}catch{/* Storage can be blocked. */}}

/** Presentation state only: no invitation or room credential is persisted here. */
export function createUnifiedEntry(){
 let visited=read(VISITED)==='1';let view:View='board';
 const stored=read(THEME);let theme:Theme=stored==='light'||stored==='dark'?stored:'auto';
 const apply=()=>{
  const effective=theme==='auto'?(view==='room'?'dark':'light'):theme;
  if(document.body?.dataset){document.body.dataset.view=view;
   document.body.toggleAttribute?.('data-returning',visited&&!location.hash&&!location.search);
   document.body.toggleAttribute?.('data-participated',visited);
   document.body.dataset.theme=effective;document.body.dataset.themePreference=theme;}
  (document.querySelectorAll?.<HTMLElement>('[data-theme-choice]')??[]).forEach(button=>button.setAttribute?.('aria-pressed',String(button.dataset.themeChoice===theme)));
  (document.querySelectorAll?.<HTMLElement>('[data-theme-toggle]')??[]).forEach(button=>{button.setAttribute?.('aria-label',`Appearance: ${theme==='auto'?'automatic':theme}. Change appearance`);button.setAttribute?.('title',`Appearance: ${theme==='auto'?'automatic':theme}`)});
 };
 const setView=(next:View)=>{view=next;apply()};
 (document.querySelectorAll?.<HTMLElement>('[data-view-target]')??[]).forEach(button=>button.addEventListener?.('click',()=>{const target=button.dataset.viewTarget;if(view!=='room'&&(target==='entry'||target==='board')){setView(target);window.scrollTo?.(0,0)}}));
 (document.querySelectorAll?.<HTMLElement>('[data-theme-choice]')??[]).forEach(button=>button.addEventListener?.('click',()=>{const choice=button.dataset.themeChoice;if(choice==='auto'||choice==='light'||choice==='dark'){theme=choice;write(THEME,theme);apply()}}));
 (document.querySelectorAll?.<HTMLElement>('[data-theme-toggle]')??[]).forEach(button=>button.addEventListener?.('click',()=>{const automatic=view==='room'?'dark':'light', inverse=automatic==='dark'?'light':'dark';theme=theme==='auto'?inverse:theme===inverse?automatic:'auto';write(THEME,theme);apply()}));
 apply();
 return {room(){visited=true;write(VISITED,'1');setView('room')},home(){setView('board')},board(){setView('board')},start(){if(view!=='room')setView('entry')}};
}
