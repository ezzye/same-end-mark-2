import type {MatchUpdate} from './match-contract';

export interface MatchScoreInput { home:string; away:string; homeGoals:number; awayGoals:number; minute:number|null }
export interface MatchEditorialInput { title:string; text:string }
export interface MatchScoreDisplay extends MatchScoreInput { [key:string]:unknown }
export interface MatchContextState { host:boolean; latest:MatchUpdate|null|undefined; connected:boolean; pending:boolean }
export interface MatchContextCallbacks { onScore(value:MatchScoreInput):void; onEditorial(value:MatchEditorialInput):void }

const bytes=(value:string)=>new TextEncoder().encode(value).length;
const validText=(value:string,chars:number,maxBytes:number,multiline=false)=>!!value.trim() && [...value].length<=chars && bytes(value)<=maxBytes && !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value);
const integer=(value:string,max:number):number|null => /^\d+$/.test(value.trim()) && Number(value)<=max ? Number(value) : null;
export function validateScore(home:string,away:string,homeGoals:string,awayGoals:string,minute:string):MatchScoreInput|string {
  home=home.trim();away=away.trim();
  if(!validText(home,40,80) || !validText(away,40,80))return 'Enter both team names (up to 40 characters each; some characters take more space).';
  if(home.toLowerCase()===away.toLowerCase())return 'Enter different team names.';
  const h=integer(homeGoals,30),a=integer(awayGoals,30),m=minute.trim()?integer(minute,150):null;
  if(h===null || a===null)return 'Enter whole-number scores from 0 to 30.';
  if(minute.trim() && m===null)return 'Enter a whole-number minute from 0 to 150, or leave it blank.';
  return {home,away,homeGoals:h,awayGoals:a,minute:m};
}
export function validateEditorial(title:string,text:string):MatchEditorialInput|string {
  title=title.trim();text=text.trim();
  if(!validText(title,100,400))return 'Enter a title of up to 100 characters.';
  if(!validText(text,600,1000,true))return 'Enter a note of up to 600 characters.';
  if(bytes(title+text)>1000)return 'The title and note together are too long; please shorten them.';
  return {title,text};
}
function usableScore(value:MatchScoreDisplay|null|undefined):value is MatchScoreDisplay {
  return !!value && typeof value.home==='string' && validText(value.home,40,80) && typeof value.away==='string' && validText(value.away,40,80) && value.home.trim().toLowerCase()!==value.away.trim().toLowerCase() && Number.isInteger(value.homeGoals) && value.homeGoals>=0 && value.homeGoals<=30 && Number.isInteger(value.awayGoals) && value.awayGoals>=0 && value.awayGoals<=30 && (value.minute===null || (Number.isInteger(value.minute) && value.minute>=0 && value.minute<=150));
}

/** The form nodes are created once so incoming room updates never replace drafts or move focus. */
export function createMatchContextView(container:HTMLElement,callbacks:MatchContextCallbacks) {
  const style=document.createElement('style');style.textContent=`.match-context{min-width:0;overflow-wrap:anywhere}.match-context fieldset{min-width:0;margin:.6rem 0;padding:.6rem}.match-context label{display:block;margin:.45rem 0}.match-context input,.match-context textarea{box-sizing:border-box;max-width:100%;width:100%}.match-context button{margin:.2rem .35rem .2rem 0}.match-context p{margin:.35rem 0}.match-context .match-error{color:#a00}`;
  const section=document.createElement('section');section.className='match-context';section.setAttribute('aria-label','Match updates');
  const label=document.createElement('strong');label.textContent='Sharer’s score update';
  const scoreboard=document.createElement('p'),time=document.createElement('small');section.append(label,scoreboard,time);
  const controls=document.createElement('div');section.append(controls);
  const scoreForm=document.createElement('form'),scoreSet=document.createElement('fieldset'),scoreLegend=document.createElement('legend');scoreLegend.textContent='Update score';scoreSet.append(scoreLegend);const scoreHint=document.createElement('p');scoreHint.textContent='Team names: up to 40 characters each.';scoreSet.append(scoreHint);scoreForm.append(scoreSet);
  function field(parent:HTMLElement,name:string,type='text',maxLength?:number) {const l=document.createElement('label'),input=document.createElement(type==='textarea'?'textarea':'input') as HTMLInputElement|HTMLTextAreaElement;l.textContent=name; if(type!=='textarea')(input as HTMLInputElement).type=type;if(maxLength)input.maxLength=maxLength;l.append(input);parent.append(l);return input}
  const home=field(scoreSet,'Home team'),away=field(scoreSet,'Away team'),homeGoals=field(scoreSet,'Home score','number'),awayGoals=field(scoreSet,'Away score','number'),minute=field(scoreSet,'Minute (optional)','number');
  for(const [input,max] of [[homeGoals,30],[awayGoals,30],[minute,150]] as const){(input as HTMLInputElement).min='0';(input as HTMLInputElement).max=String(max);(input as HTMLInputElement).step='1';input.inputMode='numeric'}
  const scoreError=document.createElement('p');scoreError.className='match-error';scoreError.setAttribute('role','alert');scoreSet.append(scoreError);
  function button(parent:HTMLElement,text:string,type:'button'|'submit'='button'){const b=document.createElement('button');b.type=type;b.textContent=text;parent.append(b);return b}
  const scoreButton=button(scoreSet,'Update score','submit'),plusHome=button(scoreSet,'+1 home'),plusAway=button(scoreSet,'+1 away');
  const noteForm=document.createElement('form'),noteSet=document.createElement('fieldset'),noteLegend=document.createElement('legend');noteLegend.textContent='Share a match note';noteSet.append(noteLegend);noteForm.append(noteSet);
  const noteSource=document.createElement('p');noteSource.textContent='Source: Sharer’s note. Title: up to 100 characters; note: up to 600 characters.';noteSet.append(noteSource);
  const title=field(noteSet,'Title'),text=field(noteSet,'Note','textarea'),noteError=document.createElement('p');noteError.className='match-error';noteError.setAttribute('role','alert');noteSet.append(noteError);const noteButton=button(noteSet,'Publish note','submit');
  controls.append(scoreForm,noteForm);container.append(style,section);
  let current:MatchContextState={host:false,latest:null,connected:false,pending:false};
  const enabled=()=>current.host && current.connected && !current.pending;
  scoreForm.addEventListener('submit',event=>{event.preventDefault();if(!enabled())return;const result=validateScore(home.value,away.value,homeGoals.value,awayGoals.value,minute.value);if(typeof result==='string'){scoreError.textContent=result;return}scoreError.textContent='';callbacks.onScore(result)});
  noteForm.addEventListener('submit',event=>{event.preventDefault();if(!enabled())return;const result=validateEditorial(title.value,text.value);if(typeof result==='string'){noteError.textContent=result;return}noteError.textContent='';callbacks.onEditorial(result)});
  function increment(which:'home'|'away') {if(!enabled())return;const latest=current.latest?.score;if(!home.value.trim() && !away.value.trim() && usableScore(latest)){home.value=latest.home;away.value=latest.away;homeGoals.value=String(latest.homeGoals);awayGoals.value=String(latest.awayGoals);minute.value=latest.minute===null?'':String(latest.minute)}
    const score=validateScore(home.value,away.value,homeGoals.value,awayGoals.value,minute.value);if(typeof score==='string'){scoreError.textContent=score;return}const key=which==='home'?'homeGoals':'awayGoals';if(score[key]>=30){scoreError.textContent='Scores cannot be higher than 30.';return}score[key]++;scoreError.textContent='';if(which==='home')homeGoals.value=String(score.homeGoals);else awayGoals.value=String(score.awayGoals);callbacks.onScore(score)}
  plusHome.addEventListener('click',()=>increment('home'));plusAway.addEventListener('click',()=>increment('away'));
  function render(state:MatchContextState){current=state;const score=state.latest?.score,valid=usableScore(score);scoreboard.textContent=valid?`${score.home} ${score.homeGoals} – ${score.awayGoals} ${score.away}${score.minute===null?'':` · minute ${score.minute}`}`:'Awaiting sharer’s score';
    const timestamp=valid ? state.latest?.issuedAtMs : undefined;time.textContent=typeof timestamp==='number' && Number.isFinite(timestamp) && !Number.isNaN(new Date(timestamp).getTime())?`Shared ${new Date(timestamp).toLocaleString()}`:'';
    controls.hidden=!state.host;for(const b of [scoreButton,plusHome,plusAway,noteButton])b.disabled=!enabled();
  }
  render(current);
  return {render,reset(){for(const input of [home,away,homeGoals,awayGoals,minute,title,text])input.value='';scoreError.textContent='';noteError.textContent='';render({host:false,latest:null,connected:false,pending:false})},destroy(){style.remove();section.remove()}};
}
