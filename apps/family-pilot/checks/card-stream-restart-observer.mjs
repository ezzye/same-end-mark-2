// Pure evaluation of simultaneous decoded live sound and muted native video.
export function isRestartObservation(sample,oldIds){
 const a=sample?.before,b=sample?.after,l=sample?.liveBefore,r=sample?.liveAfter;
 return !!(a&&b&&l&&r&&a.id&&a.src&&a.id===b.id&&a.src===b.src&&a.samePlayer&&b.samePlayer&&
  !oldIds.includes(a.id)&&!a.paused&&!b.paused&&a.muted&&b.muted&&
  Number.isFinite(a.time)&&a.time>.5&&Number.isFinite(a.frames)&&a.frames>=5&&b.time>a.time+.2&&b.frames>=a.frames+5&&
  l.src&&l.src===r.src&&!l.paused&&!r.paused&&!l.muted&&!r.muted&&r.time>l.time+.2&&
  Number.isFinite(sample.rms)&&sample.rms>.01&&Number.isFinite(sample.hz440)&&Number.isFinite(sample.hz660)&&
  sample.hz660>-60&&sample.hz660-sample.hz440>=12);
}
