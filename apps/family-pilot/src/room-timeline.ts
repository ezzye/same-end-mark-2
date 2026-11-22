import {readableNarrative} from './public-narrative';
import {CLIP_ROOM_CARD_LIMIT} from './clip-policy';
import {SCREEN_SCORE_HISTORY, type MatchUpdate} from './match-contract';
import type {CommentaryEntry} from './commentary-room';
import type {FeedEntry} from './room-feed';
import type {TranscriptEntry} from './transcript-room';
import {isRecognitionBlank,canAppendTranscript,completeTextEnd,passageComplete,unresolvedEditorialLead,correctionLead,type TranscriptPassage} from './transcript-passage';
import type {ClipCard} from './clip-contract';
import type {ClipReplay} from './clip-replay-contract';
import {stillId,type ClipStillCard} from './clip-still-contract';
import type {ClipAudioAssetCard} from './clip-audio-asset-contract';
import type {ProgrammeStillCard} from './programme-still-contract';
import {PROGRAMME_STILL_LIMIT} from './programme-still-room';

export type TimelineItem =
  | {key:string; type:'match'; value:MatchUpdate}
  | {key:string; type:'text'; value:FeedEntry}
  | {key:string; type:'clip'; value:ClipCard}
  | {key:string; type:'replay'; value:ClipReplay}
  | {key:string; type:'image'; value:ClipStillCard}
  | {key:string; type:'programme-still'; value:ProgrammeStillCard}
  | {key:string; type:'audio'; value:ClipAudioAssetCard}
  | {key:string; type:'transcript'; value:TranscriptPassage; historical?:true}
  | {key:string; type:'commentary'; value:CommentaryEntry};

/** Local discovery order only; the bounded source stores remain authoritative. */
export function createRoomTimeline(startsSavedPassage:(id:string)=>boolean=()=>false) {
  let next = 0, transcriptSequence = 0, lastTranscriptId: string | undefined;
  const textKeys = new Map<FeedEntry,string>();
  const entries = new Map<string,TimelineItem>();
  // Transcript members have observations independent of their passage row.
  const discoveries=new Map<string,number>();
  let discoverySequence=0;
  const subjectKey=(kind:string,id:string)=>`${kind}:${id}`;
  const remember=(key:string)=>{discoveries.set(key,++discoverySequence)};
  // At most the same 200 IDs as the authoritative transcript store. Group keys
  // remain stable even when an older member is evicted or corrected.
  const transcriptKeys=new Map<string,string>();
  // Keep track of starts separated by recognised blank input, including when the marker is revised.
  const startsAfterBlank=new Set<string>();
  function refreshRecognitionBoundaries(rows:readonly TimelineItem[]){
    const passages=rows.flatMap(row=>row.type==='transcript'?[row.value]:[]);
    if(!startsAfterBlank.size&&!passages.some(p=>isRecognitionBlank(p.members[0].text)))return;
    const bySource=new Map<string,TranscriptPassage[]>();
    for(const passage of passages){
      const first=passage.members[0], scope=JSON.stringify([first.roomId,first.sourceKey]);
      const grouped=bySource.get(scope);
      if(grouped)grouped.push(passage);else bySource.set(scope,[passage]);
    }
    for(const group of bySource.values()){
      group.sort((a,b)=>a.members[0].startMs-b.members[0].startMs);
      const blanks=group.flatMap(p=>isRecognitionBlank(p.members[0].text)?[p.members[0]]:[]);
      let nextBlank=0, latestBlankEnd=-Infinity, previous:TranscriptPassage|undefined, followsBlank=false;
      for(const passage of group){
        const first=passage.members[0];
        if(isRecognitionBlank(first.text)){followsBlank=true;continue}
        while(nextBlank<blanks.length&&blanks[nextBlank].startMs<=first.startMs){
          latestBlankEnd=Math.max(latestBlankEnd,blanks[nextBlank++].endMs);
        }
        const next=blanks[nextBlank];
        const overlap=latestBlankEnd>first.startMs || (next!==undefined&&next.startMs<passage.members.at(-1)!.endMs);
        if(followsBlank||overlap)startsAfterBlank.add(first.id);
        if(startsAfterBlank.has(first.id)){
          // A marker is neither speech nor a resolution of an unfinished or overlapping utterance.
          const uncertain=previous&&(!passageComplete(previous)||previous.members.at(-1)!.endMs>first.startMs);
          if(uncertain||overlap||(!previous&&!followsBlank))passage.uncertainStart=true;
          else delete passage.uncertainStart;
        }
        previous=passage;
        followsBlank=false;
      }
    }
  }
  function removeTranscript(id:string){
    const key=transcriptKeys.get(id);if(!key)return;
    startsAfterBlank.delete(id);transcriptKeys.delete(id);discoveries.delete(subjectKey('transcript',id));const item=entries.get(key);
    if(item?.type==='transcript'){
      item.value.members=item.value.members.filter(member=>member.id!==id);
      if(!item.value.members.length)entries.delete(key);
    }
  }
  return {
    addMatch(value:MatchUpdate) {
      const screen=value.kind==='screen-score';
      const key=`${screen?'screen-score':'match'}:${value.id}`;
      if(entries.has(key))return false;
      const group=[...entries.values()].filter((item):item is Extract<TimelineItem,{type:'match'}>=>
        item.type==='match'&&(item.value.kind==='screen-score')===screen);
      if(group.length>=(screen?SCREEN_SCORE_HISTORY:60)){
        entries.delete(group[0].key);
        discoveries.delete(subjectKey('match',group[0].value.id));
      }
      remember(subjectKey('match',value.id));entries.set(key,{key,type:'match',value});return true;
    },
    addText(value:FeedEntry) {
      if (textKeys.has(value)) return false;
      // An authenticated arrival supersedes a display-only restored observation.
      const previous=[...textKeys.keys()].find(e=>e.author && e.author===value.author && e.id===value.id);
      if(previous){const key=textKeys.get(previous)!;textKeys.delete(previous);textKeys.set(value,key);entries.set(key,{key,type:'text',value});return false}
      if (textKeys.size>=200) {
        const oldest=textKeys.keys().next().value as FeedEntry;
        const key=textKeys.get(oldest)!;textKeys.delete(oldest);entries.delete(key);
      }
      const key = `text:${++next}`;
      textKeys.set(value,key);
      entries.set(key,{key,type:'text',value});
      return true;
    },
    restoreText(value:FeedEntry) {
      if(textKeys.has(value))return;
      const key=`text:${++next}`,item:TimelineItem={key,type:'text',value};
      textKeys.set(value,key);
      // Place restored texts among known text arrival times without rearranging existing rows.
      const items=[...entries.values()];let index=items.findIndex(x=>x.type==='text' && (x.value.arrivedAtMs??0)>(value.arrivedAtMs??0));
      if(index<0){let last=-1;for(let i=0;i<items.length;i++)if(items[i].type==='text')last=i;index=last<0?0:last+1}
      items.splice(index,0,item);entries.clear();for(const x of items)entries.set(x.key,x);
    },
    addClip(value:ClipCard) {
      const key = `clip:${value.clipId}`;
      if (entries.has(key)) return false;
      const clips=[...entries.values()].filter(item=>item.type==='clip');
      if (clips.length>=CLIP_ROOM_CARD_LIMIT) {entries.delete(clips[0].key);discoveries.delete(clips[0].key)}
      remember(key);entries.set(key,{key,type:'clip',value});
      return true;
    },
    addAudio(value:ClipAudioAssetCard) {
      const key=`audio:${value.clipId}`;
      if(entries.has(key))return false;
      const old=[...entries.values()].filter(item=>item.type==='audio');
      if(old.length>=CLIP_ROOM_CARD_LIMIT)entries.delete(old[0].key);
      entries.set(key,{key,type:'audio',value});return true;
    },
    addImage(value:ClipStillCard) {
      const key=`image:${stillId(value)}`;
      if(entries.has(key))return false;
      const old=[...entries.values()].filter(item=>item.type==='image');
      if(old.length>=CLIP_ROOM_CARD_LIMIT)entries.delete(old[0].key);
      entries.set(key,{key,type:'image',value});return true;
    },
    addProgrammeStill(value:ProgrammeStillCard) {
      const key=`programme-still:${value.stillId}`;
      if(entries.has(key))return false;
      const item:TimelineItem={key,type:'programme-still',value};
      // Catch-up offers arrive newest first. Insert backfilled photos behind
      // later captures without rearranging the room's existing rows.
      const rows=[...entries.values()];
      const before=rows.findIndex(row=>row.type==='programme-still'&&row.value.capturedAtMs>value.capturedAtMs);
      rows.splice(before<0?rows.length:before,0,item);
      const photos=rows.filter(row=>row.type==='programme-still');
      const evicted=photos.length>PROGRAMME_STILL_LIMIT?photos[0]:undefined;
      if(evicted===item)return false;
      entries.clear();
      for(const row of rows)if(row!==evicted)entries.set(row.key,row);
      return true;
    },
    addReplay(value:ClipReplay){
      const key=`replay:${value.id}`;
      if(entries.has(key))return false;
      const old=[...entries.values()].filter(item=>item.type==='replay');
      if(old.length>=12)entries.delete(old[0].key);
      entries.set(key,{key,type:'replay',value});
      return true;
    },
    addTranscript(value:TranscriptEntry,{historical=false}={}) {
      if(transcriptKeys.has(value.id))return false;
      while(transcriptKeys.size>=200)removeTranscript(transcriptKeys.keys().next().value!);
      if(historical){
        const key=`transcript:${++transcriptSequence}`;
        entries.set(key,{key,type:'transcript',value:{members:[value]},historical:true});
        transcriptKeys.set(value.id,key);
        remember(subjectKey('transcript',value.id));
        return true;
      }
      // Corrections can split a passage into new keys. Follow the last discovered
      // signed excerpt through that split rather than keeping a stale group key.
      const priorKey=lastTranscriptId?transcriptKeys.get(lastTranscriptId):undefined;
      const last=[...entries.values()].at(-1), prior=priorKey?entries.get(priorKey):undefined;
      if(prior?.type==='transcript'&&isRecognitionBlank(prior.value.members.at(-1)!.text)&&!isRecognitionBlank(value.text)&&
         prior.value.members[0].roomId===value.roomId&&prior.value.members[0].sourceKey===value.sourceKey)startsAfterBlank.add(value.id);
      const incomplete=prior?.type==='transcript'&&!passageComplete(prior.value);
      const editorialLead=prior?.type==='transcript'&&unresolvedEditorialLead(prior.value.members.map(t=>t.text).join(' '));
      const newEditorialLead=unresolvedEditorialLead(value.text)||correctionLead(value.text);
      // Compatible offsets can extend an unfinished phrase across feed events.
      // Gaps and the missing capture identity remain explicit in the details.
      // Start a new pending passage at a standalone editorial heading, so the
      // heading is not stranded at the previous card's member limit.
      const candidate=newEditorialLead?undefined:(incomplete?prior:last);
      const append=!startsSavedPassage(value.id)&&candidate?.type==='transcript'&&!candidate.value.uncertainStart&&
        !candidate.historical&&canAppendTranscript(candidate.value,value);
      const key=append?candidate!.key:`transcript:${++transcriptSequence}`;
      if(append&&candidate?.type==='transcript'){
        const previousText=candidate.value.members.map(x=>x.text).join(' ');
        const previouslyVisible=!candidate.value.uncertainStart&&completeTextEnd(previousText)>0,previouslyReadable=readableNarrative(previousText);
        candidate.value.members.push(value);
        const nextText=candidate.value.members.map(x=>x.text).join(' ');
        // A formerly held passage becomes visible at the later arrival, even if
        // an earlier sentence had punctuation before an intervening chat post.
        if((!previouslyVisible&&completeTextEnd(nextText)>0)||(!previouslyReadable&&readableNarrative(nextText))){entries.delete(key);entries.set(key,candidate)}
      }
      else entries.set(key,{key,type:'transcript',value:{members:[value],...(incomplete&&!editorialLead&&!newEditorialLead&&prior?.type==='transcript'&&prior.value.members[0].roomId===value.roomId&&prior.value.members[0].sourceKey===value.sourceKey?{uncertainStart:true}:{})}});
      lastTranscriptId=value.id;transcriptKeys.set(value.id,key);remember(subjectKey('transcript',value.id));return true;
    },
    addCommentary(value:CommentaryEntry) {
      const key=`commentary:${value.id}`;if(entries.has(key))return false;
      remember(key);entries.set(key,{key,type:'commentary',value});return true;
    },
    reconcile(text:readonly FeedEntry[], clips:readonly ClipCard[], transcripts:readonly TranscriptEntry[] = [], commentary:readonly CommentaryEntry[] = [], match:readonly MatchUpdate[] = [], replays:readonly ClipReplay[] = [], images:readonly ClipStillCard[] = [], audio:readonly ClipAudioAssetCard[] = [], programmeStills:readonly ProgrammeStillCard[] = []) {
      const liveText = new Set(text), liveClips = new Map(clips.map(card=>[card.clipId,card])), liveTranscripts=new Map(transcripts.map(entry=>[entry.id,entry]));
      const liveMatch=new Map(match.map(entry=>[entry.id,entry]));
      const liveCommentary=new Map(commentary.map(entry=>[entry.id,entry]));
      const liveImages=new Map(images.map(entry=>[stillId(entry),entry]));
      const liveProgrammeStills=new Map(programmeStills.map(entry=>[entry.stillId,entry]));
      const liveAudio=new Map(audio.map(entry=>[entry.clipId,entry]));
      const liveReplays=new Map(replays.map(entry=>[entry.id,entry]));
      for (const [key,item] of entries) {
        if(item.type==='audio'){
          const entry=liveAudio.get(item.value.clipId),parent=entry&&liveClips.get(entry.clipId);
          if(!entry||!parent||parent.manifest.sha256!==entry.manifestSha256||entry.expiresAtMs<=Date.now()||parent.expiresAtMs<=Date.now())entries.delete(key);else item.value=entry;
        }else if(item.type==='image'){
          const entry=liveImages.get(stillId(item.value)),parent=entry&&liveClips.get(entry.clipId);
          if(!entry||!parent||parent.manifest.sha256!==entry.manifestSha256||entry.expiresAtMs<=Date.now())entries.delete(key);else item.value=entry;
        }else if(item.type==='programme-still'){
          const entry=liveProgrammeStills.get(item.value.stillId);
          if(!entry||entry.expiresAtMs<=Date.now())entries.delete(key);else item.value=entry;
        }else if(item.type==='replay'){
          const entry=liveReplays.get(item.value.id),parent=entry&&liveClips.get(entry.clipId);
          if(!entry||!parent||parent.manifest.sha256!==entry.manifestSha256||entry.expiresAtMs<=Date.now()||parent.expiresAtMs<=Date.now())entries.delete(key);else item.value=entry;
        }else if(item.type==='match'){const entry=liveMatch.get(item.value.id);if(!entry){entries.delete(key);discoveries.delete(subjectKey('match',item.value.id))}else item.value=entry;} else if (item.type==='text' && !liveText.has(item.value)) {
          entries.delete(key);textKeys.delete(item.value);
        } else if(item.type==='commentary'){const entry=liveCommentary.get(item.value.id);if(!entry){entries.delete(key);discoveries.delete(key)}else item.value=entry;
        } else if(item.type==='transcript'){for(const member of [...item.value.members]){const entry=liveTranscripts.get(member.id);if(!entry)removeTranscript(member.id);else {const index=item.value.members.findIndex(x=>x.id===member.id);if(index>=0)item.value.members[index]=entry}}
        } else if (item.type==='clip') {
          const card = liveClips.get(item.value.clipId);
          if (!card) {entries.delete(key);discoveries.delete(key)}
          else item.value = card;
        }
      }
      // A defensive reconciliation can remove a middle member. Keep the first
      // surviving passage key, but split at newly exposed gaps or other bounds.
      const ordered=[...entries.values()],rebuilt:TimelineItem[]=[];
      for(const item of ordered){
        if(item.type!=='transcript'||item.value.members.length<2){rebuilt.push(item);continue}
        const groups:TranscriptPassage[]=[];
        for(const member of item.value.members){const current=groups.at(-1);if(current&&!startsSavedPassage(member.id)&&!unresolvedEditorialLead(member.text)&&!correctionLead(member.text)&&canAppendTranscript(current,member))current.members.push(member);else groups.push({members:[member]})}
        if(item.value.uncertainStart)groups[0].uncertainStart=true;
        item.value=groups[0];rebuilt.push(item);
        for(const group of groups.slice(1)){
          const key=`transcript:${++transcriptSequence}`;rebuilt.push({key,type:'transcript',value:group});
          for(const member of group.members)transcriptKeys.set(member.id,key);
        }
      }
      refreshRecognitionBoundaries(rebuilt);
      entries.clear();for(const item of rebuilt)entries.set(item.key,item);
      return rebuilt;
    },
    discoveryOrder(kind:'transcript'|'clip'|'commentary'|'match',id:string) {return discoveries.get(subjectKey(kind,id));},
    clear() { entries.clear();textKeys.clear();transcriptKeys.clear();startsAfterBlank.clear();discoveries.clear();discoverySequence=0;transcriptSequence=0;lastTranscriptId=undefined;next=0; },
  };
}
