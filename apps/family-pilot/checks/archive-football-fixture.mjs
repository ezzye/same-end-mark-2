import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

// Offline fixture preflight: only exact, declared files and embedded bytes are used.
export async function readArchiveFootballFixture(path){
 const raw=await readFile(path),manifest=JSON.parse(raw),digest=b=>createHash('sha256').update(b).digest('hex');
 assert.equal(manifest.title,'Same End Archived Football Test');assert.equal(manifest.license,'CC BY 4.0');assert.equal(manifest.licenseUrl,'https://creativecommons.org/licenses/by/4.0/');
 assert.equal(manifest.sourcePage,"https://commons.wikimedia.org/wiki/File:2022_FIFA_World_Cup%27s_first_goal_by_Enner_Valencia_of_Ecuador_against_Qatar.webm");
 assert(manifest.credit?.includes('Mehr News Agency')&&manifest.archival&&manifest.generatedNarration&&manifest.repeatedSameGoal&&manifest.noHostingOrRoomAccess);
 const [html,video,narration]=await Promise.all([manifest.htmlPath,manifest.videoPath,manifest.narrationPath].map(p=>{assert(p?.startsWith('/'));return readFile(p)}));
 for(const [bytes,expected] of [[html,manifest.htmlSha256],[video,manifest.videoSha256],[narration,manifest.narrationSha256]])assert.equal(digest(bytes),expected,'fixture hash mismatch');
 const source=html.toString('utf8');assert(source.includes(`<title>${manifest.title}</title>`));assert(source.includes('id="start-test"'));
 for(const [id,bytes] of [['archive-video',video],['test-narration',narration]]){const element=source.match(new RegExp(`<[^>]+id="${id}"[^>]+>`))?.[0];const encoded=element?.match(/src="data:[^;]+;base64,([A-Za-z0-9+/=]+)"/)?.[1];assert(encoded&&digest(Buffer.from(encoded,'base64'))===digest(bytes),`${id} embedded source mismatch`)}
 return {html:source,manifest,manifestSha256:digest(raw)};
}
