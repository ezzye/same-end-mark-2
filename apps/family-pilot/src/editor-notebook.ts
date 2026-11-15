/**
 * The AI Editor's running record of the programme being watched, kept in memory
 * on the sharer's laptop. It is host-local background for the model, never
 * evidence. Every entry remembers the transcript excerpt that supported it, so
 * that it can be removed if that excerpt is corrected.
 */
export type NotebookNote =
  | {op:'programme'; text:string; id:string; revision:number}
  | {op:'person'; name:string; note:string; id:string; revision:number}
  | {op:'open'; text:string; id:string; revision:number}
  | {op:'close'; thread:string; text:string; id:string; revision:number};
export type NotebookContext = {programme:string; people:{name:string; note:string}[]; threads:{id:string; text:string}[]; settled:string[]};
export const NOTEBOOK_LIMITS = Object.freeze({people:12, threads:6, settled:8});
export type EditorNotebook = ReturnType<typeof createEditorNotebook>;

const FIELDS = {programme:['text'], person:['name', 'note'], open:['text'], close:['thread', 'text']} as const;
const same = (a:string, b:string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function createEditorNotebook() {
  // Each entry carries `src`, the id of the excerpt that supported it.
  let programme: {text:string; src:string} | null = null;
  let people: {key:string; name:string; note:string; src:string}[] = [];
  let threads: {id:string; text:string; src:string}[] = [];
  let settled: {text:string; src:string; openedBy:string}[] = [];
  let made = 0;

  // Returns trimmed string fields for a well-formed note, otherwise null.
  function read(note: unknown): Record<string, string> | null {
    if (typeof note !== 'object' || note === null) return null;
    const n = note as Record<string, unknown>;
    const fields = typeof n.op === 'string' && Object.hasOwn(FIELDS, n.op) ? FIELDS[n.op as keyof typeof FIELDS] : null;
    if (!fields || typeof n.id !== 'string' || n.id === '') return null;
    if (typeof n.revision !== 'number' || !Number.isSafeInteger(n.revision) || n.revision < 0) return null;
    const out: Record<string, string> = {op: n.op as string, id: n.id};
    for (const f of fields) {
      const v = n[f];
      if (typeof v !== 'string' || v.trim() === '') return null;
      out[f] = v.trim();
    }
    return out;
  }

  function applyOne(n: Record<string, string>): boolean {
    const src = n.id;
    switch (n.op) {
      case 'programme':
        if (programme && programme.text === n.text) return false;
        programme = {text: n.text, src};
        return true;
      case 'person': {
        const key = n.name.toLowerCase();
        const found = people.find(p => p.key === key);
        if (found) {
          const changed = found.note !== n.note;
          found.note = n.note;
          found.src = src;
          return changed;
        }
        people.push({key, name: n.name, note: n.note, src});
        if (people.length > NOTEBOOK_LIMITS.people) people = people.slice(people.length - NOTEBOOK_LIMITS.people);
        return true;
      }
      case 'open':
        if (threads.some(t => same(t.text, n.text))) return false;
        threads.push({id: 't' + ++made, text: n.text, src});
        if (threads.length > NOTEBOOK_LIMITS.threads) threads = threads.slice(threads.length - NOTEBOOK_LIMITS.threads);
        return true;
      case 'close': {
        const at = threads.findIndex(t => t.id === n.thread);
        if (at < 0) return false;
        const openedBy = threads[at].src;
        threads.splice(at, 1);
        if (!settled.some(s => same(s.text, n.text))) {
          settled.push({text: n.text, src, openedBy});
          if (settled.length > NOTEBOOK_LIMITS.settled) settled = settled.slice(settled.length - NOTEBOOK_LIMITS.settled);
        }
        return true;
      }
    }
    return false;
  }

  function apply(notes: readonly NotebookNote[]): number {
    let changed = 0;
    for (const note of notes) {
      const n = read(note);
      if (n && applyOne(n)) changed++;
    }
    return changed;
  }

  function context(): NotebookContext {
    return {
      programme: programme ? programme.text : '',
      people: people.map(p => ({name: p.name, note: p.note})),
      threads: threads.map(t => ({id: t.id, text: t.text})),
      settled: settled.map(s => s.text),
    };
  }

  function forget(excerptId: string): number {
    const before = (programme ? 1 : 0) + people.length + threads.length + settled.length;
    if (programme && programme.src === excerptId) programme = null;
    people = people.filter(p => p.src !== excerptId);
    threads = threads.filter(t => t.src !== excerptId);
    settled = settled.filter(s => s.src !== excerptId && s.openedBy !== excerptId);
    return before - ((programme ? 1 : 0) + people.length + threads.length + settled.length);
  }

  function clear(): void {
    programme = null;
    people = [];
    threads = [];
    settled = [];
    made = 0;
  }

  return {
    apply, context, forget, clear,
    get empty(): boolean { return !programme && !people.length && !threads.length && !settled.length; },
  };
}
