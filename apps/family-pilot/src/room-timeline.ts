import {CLIP_ROOM_CARD_LIMIT} from './clip-policy';
import type {MatchUpdate} from './match-contract';
import type {CommentaryEntry} from './commentary-room';
import type {FeedEntry} from './room-feed';
import type {TranscriptEntry} from './transcript-room';
import type {ClipCard} from './clip-contract';
import type {ClipReplay} from './clip-replay-contract';
import {stillId,type ClipStillCard} from './clip-still-contract';
import type {ClipAudioAssetCard} from './clip-audio-asset-contract';

export type TimelineItem =
  | {key:string; type:'match'; value:MatchUpdate}
  | {key:string; type:'text'; value:FeedEntry}
  | {key:string; type:'clip'; value:ClipCard}
  | {key:string; type:'replay'; value:ClipReplay}
  | {key:string; type:'image'; value:ClipStillCard}
  | {key:string; type:'audio'; value:ClipAudioAssetCard}
  | {key:string; type:'transcript'; value:TranscriptEntry}
  | {key:string; type:'commentary'; value:CommentaryEntry};

/** Local discovery order only; the bounded source stores remain authoritative. */
export function createRoomTimeline() {
  let next = 0;
  const textKeys = new Map<FeedEntry,string>();
  const entries = new Map<string,TimelineItem>();
  return {
    addMatch(value:MatchUpdate) {const key=`match:${value.id}`;if(entries.has(key))return false;const old=[...entries.values()].filter(e=>e.type==='match');if(old.length>=60)entries.delete(old[0].key);entries.set(key,{key,type:'match',value});return true;},
    addText(value:FeedEntry) {
      if (textKeys.has(value)) return false;
      if (textKeys.size>=200) {
        const oldest=textKeys.keys().next().value as FeedEntry;
        const key=textKeys.get(oldest)!;textKeys.delete(oldest);entries.delete(key);
      }
      const key = `text:${++next}`;
      textKeys.set(value,key);
      entries.set(key,{key,type:'text',value});
      return true;
    },
    addClip(value:ClipCard) {
      const key = `clip:${value.clipId}`;
      if (entries.has(key)) return false;
      const clips=[...entries.values()].filter(item=>item.type==='clip');
      if (clips.length>=CLIP_ROOM_CARD_LIMIT) entries.delete(clips[0].key);
      entries.set(key,{key,type:'clip',value});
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
    addReplay(value:ClipReplay){
      const key=`replay:${value.id}`;
      if(entries.has(key))return false;
      const old=[...entries.values()].filter(item=>item.type==='replay');
      if(old.length>=12)entries.delete(old[0].key);
      entries.set(key,{key,type:'replay',value});
      return true;
    },
    addTranscript(value:TranscriptEntry) {
      const key=`transcript:${value.id}`;if(entries.has(key))return false;entries.set(key,{key,type:'transcript',value});return true;
    },
    addCommentary(value:CommentaryEntry) {const key=`commentary:${value.id}`;if(entries.has(key))return false;entries.set(key,{key,type:'commentary',value});return true;},
    reconcile(text:readonly FeedEntry[], clips:readonly ClipCard[], transcripts:readonly TranscriptEntry[] = [], commentary:readonly CommentaryEntry[] = [], match:readonly MatchUpdate[] = [], replays:readonly ClipReplay[] = [], images:readonly ClipStillCard[] = [], audio:readonly ClipAudioAssetCard[] = []) {
      const liveText = new Set(text), liveClips = new Map(clips.map(card=>[card.clipId,card])), liveTranscripts=new Map(transcripts.map(entry=>[entry.id,entry]));
      const liveMatch=new Map(match.map(entry=>[entry.id,entry]));
      const liveCommentary=new Map(commentary.map(entry=>[entry.id,entry]));
      const liveImages=new Map(images.map(entry=>[stillId(entry),entry]));
      const liveAudio=new Map(audio.map(entry=>[entry.clipId,entry]));
      const liveReplays=new Map(replays.map(entry=>[entry.id,entry]));
      for (const [key,item] of entries) {
        if(item.type==='audio'){
          const entry=liveAudio.get(item.value.clipId),parent=entry&&liveClips.get(entry.clipId);
          if(!entry||!parent||parent.manifest.sha256!==entry.manifestSha256||entry.expiresAtMs<=Date.now()||parent.expiresAtMs<=Date.now())entries.delete(key);else item.value=entry;
        }else if(item.type==='image'){
          const entry=liveImages.get(stillId(item.value)),parent=entry&&liveClips.get(entry.clipId);
          if(!entry||!parent||parent.manifest.sha256!==entry.manifestSha256||entry.expiresAtMs<=Date.now())entries.delete(key);else item.value=entry;
        }else if(item.type==='replay'){
          const entry=liveReplays.get(item.value.id),parent=entry&&liveClips.get(entry.clipId);
          if(!entry||!parent||parent.manifest.sha256!==entry.manifestSha256)entries.delete(key);else item.value=entry;
        }else if(item.type==='match'){const entry=liveMatch.get(item.value.id);if(!entry)entries.delete(key);else item.value=entry;} else if (item.type==='text' && !liveText.has(item.value)) {
          entries.delete(key);textKeys.delete(item.value);
        } else if(item.type==='commentary'){const entry=liveCommentary.get(item.value.id);if(!entry)entries.delete(key);else item.value=entry;
        } else if(item.type==='transcript'){const entry=liveTranscripts.get(item.value.id);if(!entry)entries.delete(key);else item.value=entry;
        } else if (item.type==='clip') {
          const card = liveClips.get(item.value.clipId);
          if (!card) entries.delete(key);
          else item.value = card;
        }
      }
      return [...entries.values()];
    },
    clear() { entries.clear();textKeys.clear();next=0; },
  };
}
