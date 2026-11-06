// Pure evaluation of one simultaneous decoded-player observation.
export function isRestartObservation(sample,oldIds){
 const a=sample?.before,b=sample?.after;
 return !!(a&&b&&a.id&&a.src&&a.id===b.id&&a.src===b.src&&a.samePlayer&&b.samePlayer&&
  !oldIds.includes(a.id)&&!a.paused&&!b.paused&&!a.muted&&!b.muted&&
  Number.isFinite(a.time)&&a.time>.5&&Number.isFinite(a.frames)&&a.frames>=5&&
  Number.isFinite(sample.rms)&&sample.rms>.01&&Number.isFinite(sample.hz440)&&Number.isFinite(sample.hz660)&&
  sample.hz660>-60&&sample.hz660-sample.hz440>=12);
}
