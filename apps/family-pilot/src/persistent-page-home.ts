import {keeperBridge,keeperAttachment,listOwnerPages,clearKeeperAttachment} from './persistent-page-entry';

export function pageHome(actions:{
  create:(name:string)=>void;open:(id:string)=>void;attach:(invitation:string)=>void;remove:(id:string,name:string)=>void;userBusy:()=>boolean;notice:(text:string)=>void;
}) {
  const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T|null;
  const area=el('lasting-pages'),select=el<HTMLSelectElement>('saved-pages');
  let triedStartup=false,revision=0;
  const button=(id:string,fn:()=>void)=>el(id)?.addEventListener?.('click',fn);
  button('page-create',()=>actions.create(el<HTMLInputElement>('page-name')?.value??''));
  button('page-return',()=>{if(select?.value)actions.open(select.value);});
  button('page-delete',()=>{const chosen=select?.selectedOptions?.[0];if(chosen?.value)actions.remove(chosen.value,chosen.textContent||'this room');});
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
      const [owners,saved]=await Promise.all([listOwnerPages(),bridge?keeperAttachment():undefined]);
      if(version!==revision)return;
      const previous=select.value;
      select.replaceChildren(...owners.map(owner=>new Option(owner.name,owner.roomId)));
      if(owners.some(owner=>owner.roomId===previous))select.value=previous;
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
