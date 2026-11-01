// Test-only init script: no promise interception or media mutation.
export function installMobileLateJoinObserver() {
  const original = HTMLMediaElement.prototype.play;
  const record = {options: null, optionCalls: 0, first: {audio: null, video: null}, counts: {audio: 0, video: 0}, overflow: false, error: null};
  const fields = ['timescale','firstPtsTicks','firstCommonTicks','commonTimescale','editMediaTimeTicks','movieTimescale'];
  const captureMap = map => Object.fromEntries(fields.map(field => [field, map[field]]));
  const captureRanges = element => {
    if (element.buffered.length > 8) {record.overflow = true; return [];}
    return Array.from({length: element.buffered.length}, (_, i) => [element.buffered.start(i),element.buffered.end(i)]);
  };
  const wrapped = function(...args) {
    try {
      const name = this === document.querySelector('#player') ? 'video' : this === document.querySelector('audio[data-role="independent-audio"]') ? 'audio' : null;
      if (name) {
        if (++record.counts[name] > 1000) record.overflow = true;
        if (!record.first[name]) record.first[name] = {currentTime: this.currentTime, ranges: captureRanges(this), readyState: this.readyState};
      }
    } catch {record.error = 'native observation failed';}
    return Reflect.apply(original,this,args);
  };
  HTMLMediaElement.prototype.play = wrapped;
  window.mobileLateJoinProbe = {
    recordOptions(options) {
      try {
        if (++record.optionCalls > 1) {record.overflow = true; return;}
        record.options = {startCommonSeconds:options.startCommonSeconds,firstAudioSequence:options.firstAudioSequence,audioMap:captureMap(options.audioMap),videoMap:captureMap(options.videoMap)};
      } catch {record.error='start observation failed';}
    },
    snapshot() {
      const current = {};
      for (const [name,selector] of [['video','#player'],['audio','audio[data-role="independent-audio"]']]) {
        try {
          const element = document.querySelector(selector);
          current[name] = element ? {currentTime:element.currentTime,ranges:captureRanges(element),paused:element.paused,readyState:element.readyState,seeking:element.seeking} : null;
        } catch {record.error='current observation failed';current[name]=null;}
      }
      return structuredClone({...record,current});
    },
    dispose() {if (HTMLMediaElement.prototype.play === wrapped) HTMLMediaElement.prototype.play = original;},
  };
}
