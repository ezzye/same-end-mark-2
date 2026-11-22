import type {PageManifest} from '../page-manifest.mjs';

/** A connection can temporarily lose its confirmed head while a replacement is fetched. */
export function pageMembership(){
 let confirmed:PageManifest|null=null,current=new Set<string>(),seen=new Set<string>();
 return {
   update(page:PageManifest|null){
     if(page&&confirmed&&(page.revision<confirmed.revision||page.revision===confirmed.revision&&page.hash!==confirmed.hash))return false;
     current=new Set(page?.entries.map(e=>e.id));
     if(page){confirmed=page;for(const id of current)seen.add(id);}
     return true;
   },
   includes:(id:string)=>current.has(id),
   newChat:(id:string)=>!seen.has(id),
 };
}
