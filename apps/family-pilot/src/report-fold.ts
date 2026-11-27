const FOLD_CHARS=1700;
const controls=new WeakMap<HTMLElement,HTMLButtonElement>();
let bodyId=0;

/** Use the same disclosure for a report in the live feed and on a saved page. */
export function updateReportFold(row:HTMLElement,body:HTMLElement,report:boolean){
 const long=report&&(body.textContent?.length??0)>FOLD_CHARS;
 let toggle=controls.get(row);
 if(long&&!toggle){
  const button=document.createElement('button');
  button.type='button';
  button.dataset.action='report-more';
  body.id||='same-end-full-report-'+(++bodyId);
  button.setAttribute('aria-controls',body.id);
  button.onclick=()=>state(row,button,row.dataset.longReport!=='open');
  controls.set(row,button);
  toggle=button;
 }
 if(!toggle)return;
 toggle.hidden=!long;
 if(!long){delete row.dataset.longReport;return;}
 if(toggle.previousElementSibling!==body)body.after(toggle);
 if(!row.dataset.longReport)state(row,toggle,false);
}

function state(row:HTMLElement,button:HTMLButtonElement,open:boolean){
 row.dataset.longReport=open?'open':'folded';
 button.textContent=open?'Show less':'Read the full report';
 button.setAttribute('aria-expanded',String(open));
}
