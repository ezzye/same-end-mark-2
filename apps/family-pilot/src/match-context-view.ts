import type {MatchUpdate} from './match-contract';

export interface MatchScoreInput { home:string; away:string; homeGoals:number; awayGoals:number; minute:number|null }
export interface MatchEditorialInput { title:string; text:string }
export interface MatchScoreDisplay extends MatchScoreInput { [key:string]:unknown }
export interface MatchContextState { host:boolean; latest:MatchUpdate|null|undefined; connected:boolean; pending:boolean }
export interface MatchContextCallbacks { onEditorial(value:MatchEditorialInput):void }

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
  const legacy=document.createElement('div'),label=document.createElement('strong');label.textContent='Earlier score reported by the sharer';
  const scoreboard=document.createElement('p'),time=document.createElement('small');legacy.append(label,scoreboard,time);section.append(legacy);
  const controls=document.createElement('div');section.append(controls);
  function field(parent:HTMLElement,name:string,type='text',maxLength?:number) {const l=document.createElement('label'),input=document.createElement(type==='textarea'?'textarea':'input') as HTMLInputElement|HTMLTextAreaElement;l.textContent=name; if(type!=='textarea')(input as HTMLInputElement).type=type;if(maxLength)input.maxLength=maxLength;l.append(input);parent.append(l);return input}
  function button(parent:HTMLElement,text:string,type:'button'|'submit'='button'){const b=document.createElement('button');b.type=type;b.textContent=text;parent.append(b);return b}
  const noteForm=document.createElement('form'),noteSet=document.createElement('fieldset'),noteLegend=document.createElement('legend');noteLegend.textContent='Share a match note';noteSet.append(noteLegend);noteForm.append(noteSet);
  const noteSource=document.createElement('p');noteSource.textContent='Source: Sharer’s note. Title: up to 100 characters; note: up to 600 characters.';noteSet.append(noteSource);
  const title=field(noteSet,'Title'),text=field(noteSet,'Note','textarea'),noteError=document.createElement('p');noteError.className='match-error';noteError.setAttribute('role','alert');noteSet.append(noteError);const noteButton=button(noteSet,'Publish note','submit');
  controls.append(noteForm);container.append(style,section);
  let current:MatchContextState={host:false,latest:null,connected:false,pending:false};
  const enabled=()=>current.host && current.connected && !current.pending;
  noteForm.addEventListener('submit',event=>{event.preventDefault();if(!enabled())return;const result=validateEditorial(title.value,text.value);if(typeof result==='string'){noteError.textContent=result;return}noteError.textContent='';callbacks.onEditorial(result)});
  function render(state:MatchContextState){current=state;const score=state.latest?.score,valid=usableScore(score);section.hidden=!state.host&&!valid;legacy.hidden=!valid;scoreboard.textContent=valid?`${score.home} ${score.homeGoals} – ${score.awayGoals} ${score.away}${score.minute===null?'':` · minute ${score.minute}`}`:'';
    const timestamp=valid ? state.latest?.issuedAtMs : undefined;time.textContent=typeof timestamp==='number' && Number.isFinite(timestamp) && !Number.isNaN(new Date(timestamp).getTime())?`Shared ${new Date(timestamp).toLocaleString()}`:'';
    controls.hidden=!state.host;noteButton.disabled=!enabled();
  }
  render(current);
  return {render,reset(){for(const input of [title,text])input.value='';noteError.textContent='';render({host:false,latest:null,connected:false,pending:false})},destroy(){style.remove();section.remove()}};
}
