import {sharedClipTime} from './clip-presentation';
import type {ReceivedRecap,RecapExcerpt} from './received-recap';

type Options={
  opener:HTMLButtonElement;
  dialog:HTMLDialogElement;
  read:()=>ReceivedRecap;
  target:(item:RecapExcerpt)=>HTMLElement|undefined;
  sourceLabel:(entry:RecapExcerpt)=>string;
};

function identity(entry:RecapExcerpt){
  return JSON.stringify([entry.sourceKey,entry.key.split(':',1)[0],entry.sourceId]);
}

function clock(ms:number){
  const seconds=Math.floor(ms/1000);
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

function detail(entry:RecapExcerpt,source:string,recordingNumber?:number){
  const provenance=entry.kind==='ai'?(entry.edited?'Live text, edited by the sharer':entry.correction?'Live text correction':'Live text'):
    entry.kind==='screen-score'?`${entry.earlierScreenReading?'Earlier screen reading':'Screen reading'} · may be wrong or from a replay`:
    entry.correction?'Transcript correction, check the original words':
    entry.kind==='transcript'||entry.kind==='clip-transcript'?'Automatic transcript':
    entry.reportType==='score'?'Reported score':'Editorial note';
  const parts=[source,provenance];
  if(entry.revised)parts.push('Updated');
  if(entry.position){
    const p=entry.position;
    parts.push(`Recording ${recordingNumber} · ${p.precision==='estimated'?'approx. ':''}${clock(p.startMs)}–${clock(p.endMs)}`);
  }else if(entry.sourceStartMs!==undefined&&entry.sourceEndMs!==undefined){
    parts.push(`Speech sample ${clock(entry.sourceStartMs)}–${clock(entry.sourceEndMs)}`);
  }
  if(entry.sharedAtMs!==undefined)parts.push('Shared '+sharedClipTime(entry.sharedAtMs));
  return parts.join(' · ');
}

/** Keep the selection steady until the reader asks for new posts. Corrections and
 * withdrawals apply immediately to the selected sources. This view owns no media. */
export function createCatchUpView({opener,dialog,read,target,sourceLabel}:Options){
  const list=dialog?.querySelector?.<HTMLOListElement>('#catch-up-posts');
  const coverage=dialog?.querySelector?.<HTMLElement>('#catch-up-coverage');
  const status=dialog?.querySelector?.<HTMLElement>('#catch-up-status');
  const refresh=dialog?.querySelector?.<HTMLButtonElement>('#catch-up-refresh');
  const close=dialog?.querySelector?.<HTMLButtonElement>('#catch-up-close');
  // During an update, an older page may be paired with a newer client.
  // Keep the rest of that room usable if the catch-up controls are missing.
  if(!opener||!list||!coverage||!status||!refresh||!close||typeof dialog.showModal!=='function'){
    if(opener)opener.hidden=true;
    return {sync(){},clear(){}};
  }
  const rows=new Map<string,{item:RecapExcerpt;node:HTMLLIElement;meta:HTMLElement;body:HTMLElement;jump:HTMLButtonElement}>();

  // The number identifies a capture within the open recap, including restarts by one sharer.
  const recordings=new Map<string,number>();
  let nextRecording=1;
  let changeNotice='';
  const clearRows=()=>{
    recordings.clear();nextRecording=1;
    rows.clear();list.replaceChildren();status.textContent='';refresh.hidden=true;changeNotice='';
  }
  const render=(reselect:boolean)=>{
    if(!dialog.open)return;
    const recap=read();
    const current=new Map(recap.candidates.map(item=>[identity(item),item]));
    const wanted=reselect?recap.items:[...rows.keys()].flatMap(id=>current.get(id)??[]);
    const ids=new Set(wanted.map(identity));
    let changed=false,removed=false,lostFocus=false;
    for(const [id,row] of rows){
      if(ids.has(id))continue;
      lostFocus||=row.node.contains(dialog.ownerDocument.activeElement);
      row.node.remove();rows.delete(id);removed=true;
    }
    const shownRecordings=new Set<string>();
    for(const item of wanted){
      const id=identity(item);
      let row=rows.get(id);
      if(!row){
        const doc=dialog.ownerDocument,node=doc.createElement('li'),meta=doc.createElement('small'),body=doc.createElement('p'),jump=doc.createElement('button');
        jump.type='button';jump.textContent='Go to post';
        jump.onclick=()=>{
          render(false);
          const latest=rows.get(id)?.item,element=latest&&target(latest);
          if(!element){status.textContent='This post is no longer available.';return}
          dialog.close();element.tabIndex=-1;element.focus({preventScroll:true});element.scrollIntoView({block:'center',behavior:'instant'});
        };
        node.append(meta,body,jump);list.append(node);row={item,node,meta,body,jump};rows.set(id,row);
      }else if(row.item.text!==item.text)changed=true;
      let recordingNumber:number|undefined;
      if(item.position){
        const recording=JSON.stringify([item.sourceKey,item.position.recordingId]);
        shownRecordings.add(recording);
        recordingNumber=recordings.get(recording);
        if(recordingNumber===undefined){recordingNumber=nextRecording++;recordings.set(recording,recordingNumber)}
      }
      const label=detail(item,sourceLabel(item),recordingNumber);
      if(row.meta.textContent!==label)row.meta.textContent=label;
      if(row.body.textContent!==item.text)row.body.textContent=item.text;
      row.item=item;
    }
    for(const recording of recordings.keys())if(!shownRecordings.has(recording))recordings.delete(recording);
    if(reselect){
      // Row reuse preserves the identity of the original post buttons.
      for(const item of wanted)list.append(rows.get(identity(item))!.node);
    }
    refresh.hidden=!recap.items.some(item=>!ids.has(identity(item)));
    const correctionAvailable=recap.items.some(item=>item.correction&&!ids.has(identity(item)));
    if(lostFocus)(refresh.hidden?close:refresh).focus({preventScroll:true});
    if(reselect)changeNotice='';
    else if(removed)changeNotice='An update was removed from this selection.';
    else if(changed)changeNotice='An update has changed.';
    const note=correctionAvailable?'A correction is available. Select Show latest updates to see it.':
      !wanted.length?(recap.items.length?'New updates are available.':'No complete match updates have reached this feed yet.'):
      changeNotice;
    if(status.textContent!==note)status.textContent=note;
    const clocks=wanted.some(item=>item.position||item.sourceStartMs!==undefined);
    const description=clocks?recap.limitation+' Each recording has its own clock.':recap.limitation;
    if(coverage.textContent!==description)coverage.textContent=description;
  }
  opener.onclick=()=>{clearRows();dialog.showModal();render(true)};
  close.onclick=()=>dialog.close();
  refresh.onclick=()=>{
    const recap=read();
    const selected=new Set(rows.keys());
    const pending=recap.items.find(item=>item.correction&&!selected.has(identity(item)));
    render(true);
    const jump=pending&&rows.get(identity(pending))?.jump;
    if(jump){jump.focus({preventScroll:true});jump.scrollIntoView({block:'center',behavior:'instant'})}
    else close.focus({preventScroll:true});
  };
  dialog.addEventListener('close',()=>{if(!dialog.open)clearRows()});
  return {sync:()=>render(false),clear:()=>{if(dialog.open)dialog.close();clearRows()}};
}
