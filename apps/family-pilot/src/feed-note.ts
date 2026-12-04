// The one line under the feed's heading that says what the page keeps (ADR-130). It follows the settings in force
// and the kind of programme being shared, so it never describes football to a room watching something else.
import type {HighlightSettings} from './streaming-config';

export function feedKeptNote(settings:Pick<HighlightSettings,'enabled'|'routineClips'|'routinePictures'|'writing'>,profile:'football'|'boxing'|'drama'|'general'):string{
 if(!settings.enabled)return '';
 const sparseMedia=!settings.routineClips&&!settings.routinePictures;
 const moments=profile==='football'?'the goals, the big chances and decisions':profile==='boxing'?'the knockdowns, the big rounds and the result':'the main moments';
 if(sparseMedia&&settings.writing==='moments')return `The live picture comes first. This page keeps ${moments}, and a summary.`;
 if(sparseMedia)return `The live picture comes first. This page keeps clips and pictures of ${moments}, with the full written account.`;
 return settings.writing==='moments'?`This page keeps regular clips and pictures, with writing for ${moments} and a summary.`:'';
}
