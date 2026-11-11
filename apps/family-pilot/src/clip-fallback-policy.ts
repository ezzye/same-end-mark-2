import type {ClipCard} from './clip-contract';
import type {ResumeSnapshot} from './clip-resume-pool';
/** Cost comparison only. Call with authenticated, current family members after
 * the old operation and its digest owner have settled. Normal delivery
 * admission and audio safety gates still apply to the selected asset. */
export function cheaperSmallClip(parent:ClipCard,child:ClipCard|undefined,original:ResumeSnapshot|undefined,childResume:ResumeSnapshot|undefined,childAvailable:boolean):boolean{
 if(!child||!childAvailable||!original||parent.clipId===child.clipId)return false;
 const parentBytes=parent.totalBytes+parent.manifest.lengthBytes,childBytes=child.totalBytes+child.manifest.lengthBytes;
 const valid=(s:ResumeSnapshot,expected:number)=>Number.isSafeInteger(expected)&&expected>0&&s.reserved===expected&&Number.isSafeInteger(s.presentBytes)&&s.presentBytes>=0&&s.presentBytes<=expected;
 if(!valid(original,parentBytes)||!Number.isSafeInteger(childBytes)||childBytes<1||childBytes>=parentBytes||childResume&&!valid(childResume,childBytes))return false;
 return childBytes<parentBytes-original.presentBytes;
}
