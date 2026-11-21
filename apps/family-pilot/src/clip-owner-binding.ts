import type {ClipCard} from './clip-contract';
type Owner = {kind:'primary'|'source';card:ClipCard};
/** Once an ID collides, keep it unavailable while retained in the bounded quarantine: an old
 * clip-only link cannot identify either author after one card disappears. */
export function createClipOwnerBinding(primary:()=>readonly ClipCard[],sources:()=>readonly ClipCard[]=()=>[],admitted:(id:string)=>{sourceKey:string}|undefined=()=>undefined){
 // Keep a bounded recent quarantine; never block unrelated IDs.
 const conflicts=new Set<string>();
 const remember=(id:string)=>{conflicts.delete(id);conflicts.add(id);if(conflicts.size>256)conflicts.delete(conflicts.values().next().value!)};
 const conflicted=(id:string)=>conflicts.has(id);
 function snapshot(){
  const candidates=new Map<string,Owner>(),duplicates=new Set<string>();
  for(const [kind,cards] of [['primary',primary()],['source',sources()]] as const)for(const card of cards){
   if(candidates.has(card.clipId)){duplicates.add(card.clipId);remember(card.clipId);continue}
   candidates.set(card.clipId,{kind,card});
  }
  for(const [id,owner] of candidates)if(duplicates.has(id)||conflicted(id)||owner.kind==='source'&&admitted(id)?.sourceKey!==owner.card.sourceKey)candidates.delete(id);
  return candidates;
 }
 const matches=(asset:{clipId:string;sourceKey:string;manifestSha256:string},owners:Map<string,Owner>)=>{const card=owners.get(asset.clipId)?.card;return !!card&&card.sourceKey===asset.sourceKey&&card.manifest.sha256===asset.manifestSha256};
 return {resolve(id:string){return snapshot().get(id)},cards(){return [...snapshot().values()].map(owner=>owner.card)},
  resolveAsset(id:string,primaryParent:(id:string)=>string|undefined,sourceParent?:(id:string)=>string|null|undefined){
   const owners=snapshot(),host=primaryParent(id),source=sourceParent?.(id);
   if(source===null||(host!==undefined&&source!==undefined)){remember(id);return}
   if(conflicted(id))return;
   const parent=host??source;
   if(!parent||parent===id)return owners.get(id);
   if(primary().some(card=>card.clipId===id)||sources().some(card=>card.clipId===id)){remember(id);return}
   const owner=owners.get(parent);
   return owner?.kind===(host!==undefined?'primary':'source')?owner:undefined;
  },
  matches(asset:{clipId:string;sourceKey:string;manifestSha256:string}){return matches(asset,snapshot())},filterAssets<T extends {clipId:string;sourceKey:string;manifestSha256:string}>(assets:readonly T[]){const owners=snapshot();return assets.filter(asset=>matches(asset,owners))},
  clear(){conflicts.clear()}};
}
