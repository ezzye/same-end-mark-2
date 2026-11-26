import {isAbandonedReport,isReportPlaceholder} from '../report-contract.mjs';
import type {CommentaryEntry} from './commentary-room';

/** A reader waits this long for a held place to be filled, then stops showing it: its sharer may have left. */
export const REPORT_PLACE_WAIT_MS=180_000;
const firstSeen=new Map<string,number>();

/** A signed post that keeps a report's place: `waiting` while the writing may still come, `gone` once it will not. */
export function reportPlace(entry:CommentaryEntry,now=performance.now()):'waiting'|'gone'|undefined {
 if(isAbandonedReport(entry))return 'gone';
 if(!isReportPlaceholder(entry))return;
 let at=firstSeen.get(entry.id);
 if(at===undefined){if(firstSeen.size>=400)firstSeen.delete(firstSeen.keys().next().value!);firstSeen.set(entry.id,at=now)}
 return now-at>REPORT_PLACE_WAIT_MS?'gone':'waiting';
}
/** How long until the oldest waiting place among these should be looked at again, or nothing. */
export function nextReportPlaceCheck(entries:readonly CommentaryEntry[],now=performance.now()):number|undefined {
 let soonest:number|undefined;
 for(const entry of entries)if(reportPlace(entry,now)==='waiting'){const left=firstSeen.get(entry.id)!+REPORT_PLACE_WAIT_MS-now+500;soonest=soonest===undefined?left:Math.min(soonest,left)}
 return soonest;
}
