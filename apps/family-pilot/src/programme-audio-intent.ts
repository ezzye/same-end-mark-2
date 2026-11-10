/** Programme ownership and user sound intent, independent of temporary buffering. */
export function deriveProgrammeAudioIntent(state: {intent:string;owner?:string|null;pending?:string|null;selection?:{kind:string;origin:string;finished?:boolean}}, soundEnabled:boolean): 'live'|'borrowed'|'paused' {
 if (!soundEnabled || state.intent === 'paused') return 'paused';
 if (state.owner === 'audio' || state.pending === 'audio' || state.selection?.kind === 'audio' && state.selection.origin === 'manual' && !state.selection.finished) return 'borrowed';
 return 'live';
}
