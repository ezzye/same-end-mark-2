import {adCueScore} from '../ad-cues.mjs';
/** Sharer-side check. A signed excerpt mixing promotion and sport stays intact
 * and is withheld from Editor copy; the original transcript remains available. */
export function isSharerEditorAdvertising(text:unknown):boolean {
 return typeof text==='string'&&(adCueScore(text)>=2||/\b(?:advertising|commercial) break\b/i.test(text));
}
