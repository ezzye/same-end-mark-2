/** Keep pointer focus on a native timeline disclosure without scrolling it
 * between pointer-down and pointer-up. Does not cancel or synthesize events. */
export function focusTimelineSummaryWithoutScroll(event:PointerEvent,timeline:HTMLElement):boolean {
 if(!event.isTrusted||!event.isPrimary||event.button!==0)return false;
 const target=event.target as Element|null;
 const summary=target?.closest?.('summary') as HTMLElement|null;
 if(!summary||!timeline.contains(summary)||target?.closest?.('[inert],[disabled],[aria-disabled="true"]')||summary.closest('[inert],[disabled],[aria-disabled="true"]'))return false;
 const details=summary.parentElement;
 if(!details||details.tagName!=='DETAILS'||details.firstElementChild!==summary||summary.ownerDocument.activeElement===summary)return false;
 try{summary.focus({preventScroll:true});return true}catch{return false}
}
