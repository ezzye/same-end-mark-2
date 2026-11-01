import {projectReportedMarker} from './native-marker-observer';
import type {ClockAnchor,MarkerEvent} from './native-marker-observer';
/** Only anchors sampled at/after the permanent measurement boundary are eligible. */
export function projectAfterBoundary(event:MarkerEvent,anchors:ClockAnchor[],boundaryContextTime:number){
 if(!Number.isFinite(boundaryContextTime)||boundaryContextTime<=0||event.firstFrame/event.sampleRate<boundaryContextTime)return {reason:'Marker precedes measurement boundary',anchorCount:0};
 return projectReportedMarker(event,anchors.filter(a=>a.contextTime>=boundaryContextTime));
}
