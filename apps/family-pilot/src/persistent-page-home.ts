import {keeperBridge,keeperAttachment,listOwnerPages,clearKeeperAttachment} from './persistent-page-entry';

export function pageHome(actions:{
  create:(name:string)=>void;open:(id:string)=>void;attach:(invitation:string)=>void;remove:(id:string,name:string,retry:boolean)=>void;userBusy:()=>boolean;notice:(text:string)=>void;
}) {
  const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T|null;
  const area=el('lasting-pages'),select=el<HTMLSelectElement>('saved-pages');
  let triedStartup=false,revision=0;
  let owners:Awaited<ReturnType<typeof listOwnerPages>>=[];
  const chosen=()=>owners.find(owner=>owner.roomId===select?.value);
  const controls=()=>{
    const pending=chosen()?.cleanupPending===true;
    const open=el<HTMLButtonElement>('page-return'),remove=el<HTMLButtonElement>('page-delete');
    if(open)open.hidden=pending;
    if(remove)remove.textContent=pending?'Finish deleting…':'Delete this room…';
  };
  select?.addEventListener?.('change',controls);
  const button=(id:string,fn:()=>void)=>el(id)?.addEventListener?.('click',fn);
  button('page-create',()=>actions.create(el<HTMLInputElement>('page-name')?.value??''));
  button('page-return',()=>{const owner=chosen();if(owner&&!owner.cleanupPending)actions.open(owner.roomId);});
  button('page-delete',()=>{const owner=chosen();if(owner)actions.remove(owner.roomId,owner.name,owner.cleanupPending===true);});
  button('keeper-attach',()=>actions.attach(el<HTMLInputElement>('keeper-invitation')?.value.trim()??''));
  button('keeper-detach',()=>{void clearKeeperAttachment().then(()=>{const b=el('keeper-detach');if(b)b.hidden=true;actions.notice('The keeper will open Home next time.');}).catch(()=>actions.notice('Could not change the keeper startup setting.'));});
  return async (available:boolean,canCreate:boolean,tryStartup:boolean)=>{
    if(!area||!select)return;
    area.hidden=!available;
    if(!available){const row=el('page-return-controls');if(row)row.hidden=true;return;}
    const version=++revision, bridge=keeperBridge();
    const create=el<HTMLButtonElement>('page-create');if(create)create.disabled=!canCreate||actions.userBusy();
    const attach=el('keeper-attach-controls');if(attach)attach.hidden=!bridge;
    try{
      const [currentOwners,saved]=await Promise.all([listOwnerPages(),bridge?keeperAttachment():undefined]);
      if(version!==revision)return;
      owners=currentOwners;
      const previous=select.value;
      select.replaceChildren(...owners.map(owner=>new Option(owner.name+(owner.cleanupPending?' (finish deleting)':''),owner.roomId)));
      if(owners.some(owner=>owner.roomId===previous))select.value=previous;
      controls();
      const savedRow=el('page-return-controls');if(savedRow)savedRow.hidden=!owners.length;
      const detach=el('keeper-detach');if(detach)detach.hidden=!saved;
      if(bridge && tryStartup && !triedStartup && !actions.userBusy()){
        triedStartup=true;
        if(saved?.role==='owner')actions.open(saved.roomId);
        if(saved?.role==='viewer')actions.attach(saved.invitation);
      }
    }catch{actions.notice('Saved pages could not be opened in this browser profile.');}
  };
}
