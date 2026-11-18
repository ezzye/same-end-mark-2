import type {ProgrammeReference} from './programme-listing';

/** Lexical spellings for local recognition of one selected fixture. */
export function programmeSpeechHints(reference:ProgrammeReference|null):readonly string[] {
  if(reference?.kind!=='football'||reference.peopleContext!=='match squad'||reference.teams.length!==2||!reference.people.length)return [];
  const names=new Set<string>();
  for(const raw of [...reference.teams,...reference.people]){
    const name=raw.normalize('NFC').trim().replace(/ +/g,' ');
    if(name.length>80 || !/^[\p{L}\p{M}\p{N} .’'&/\p{Pd}]+$/u.test(name) || !/\p{L}/u.test(name))return [];
    names.add(name);
  }
  // Whisper can use the complete list or a compact surname form. Avoid a partial squad.
  return Object.freeze(names.size<=62?[...names]:[]);
}
