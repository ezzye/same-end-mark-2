import type { TranscriptEvent } from './transcript-event-selection';
import type { TranscriptEntry } from './transcript-room';
import type { ProgrammePosition } from './programme-position';
type Scope = {
    roomId: string;
    sourceKey: string;
};
type Card = Scope & {
    clipId: string;
};
type Lookup = {
    scope: Scope;
    subject: (id: string) => TranscriptEntry | undefined;
    position: (id: string) => ProgrammePosition | undefined;
};
type Stored = {
    scope: Scope;
    event: TranscriptEvent;
};
const same = (a: Scope, b: Scope) => a.roomId === b.roomId && a.sourceKey === b.sourceKey;
/** Ephemeral host-local evidence; the returned card remains authoritative for peers. */
export function createLocalEventProvenance() {
    let epoch = 0;
    const items = new Map<string, Stored>();
    return {
        begin(scope: Scope, event: TranscriptEvent) {
            if (!scope.roomId || !scope.sourceKey || !event?.recordingId || !event.evidence?.length)
                throw Error('Event provenance unavailable');
            const v = epoch, owner = { ...scope }, snapshot = structuredClone(event);
            return { commit(card: Card) {
                    if (v !== epoch || !card?.clipId || !same(owner, card))
                        return false;
                    items.set(card.clipId, { scope: owner, event: snapshot });
                    while (items.size > 200)
                        items.delete(items.keys().next().value!);
                    return true;
                } };
        },
        get(clipId: string, lookup: Lookup) {
            const stored = items.get(clipId);
            if (!stored || !same(stored.scope, lookup.scope))
                return;
            let current = false;
            try {
                current = stored.event.evidence.every(e => {
                    const transcript = lookup.subject(e.id), position = lookup.position(e.id);
                    return !!transcript && transcript.roomId === stored.scope.roomId && transcript.sourceKey === stored.scope.sourceKey && transcript.revision === e.revision && transcript.signature === e.transcriptSignature && !!position && position.roomId === stored.scope.roomId && position.sourceKey === stored.scope.sourceKey && position.recordingId === stored.event.recordingId && position.subject.kind === 'transcript' && position.subject.id === e.id && position.subject.signature === e.transcriptSignature && position.signature === e.positionSignature;
                });
            }
            catch { }
            return { current, event: structuredClone(stored.event) };
        },
        clear() { epoch++; items.clear(); }
    };
}
