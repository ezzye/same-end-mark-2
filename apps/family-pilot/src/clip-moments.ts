import {sameScoreTransition,scoreWatchCall,type ScoreWatchCut} from './score-watch';
import {createAdjacentScoreCue} from './adjacent-score-cue';
import {MOMENT_DRAFT_MS,ROUTINE_PACING,createClipPublicationBudget,type ClipPacing,type ClipPublicationBudget} from './clip-policy';
import {momentSpeechHint,type SpeechHint,type SpokenLine} from './moment-speech-hint';
import type { MediaInput, Publisher, PublisherOptions } from "./contracts";
import { CLIP_MAX_BYTES, CLIP_MAX_OBJECTS } from "./clip-contract";
import { ownCaptureTracks, selectCaptureTracks } from "./capture-lifetime";
import { type RoundClock, roundElapsed } from "./clip-clock";

const DRAFT_MAX_AGE_MS = 30 * 60 * 1000;

export type MomentTranscript = { id: string; startMs: number; endMs: number; text: string };
type Source = { track?: MediaStreamTrack; startedAt: number; signal: AbortSignal };
type Dependencies = {
  choose: () => Promise<MediaStream>;
  publisher: (stream: MediaStream, options: PublisherOptions) => Promise<Publisher>;
  publish: (
    caption: string,
    objects: MediaInput[],
    duration: number,
    signal: AbortSignal,
    stillCurrent?:()=>boolean,
  ) => Promise<unknown>;
  capacity: () => { used: number; count: number; busy: boolean };
  current: () => boolean;
  ready: () => boolean;
  sourceChanged?: (source: Source | undefined) => void;
  onEncoderFailure?: (detail:string) => void;
  changed: (status: string) => void;
  pacing?: ClipPacing;
  /** False when sport words in the speech are not cues, as in a film or drama (ADR-080). */
  spokenCues?: () => boolean;
  chanceCues?:()=>boolean;
  budget?: ClipPublicationBudget;
  fusedGoals?:()=>boolean;
  now?: () => RoundClock;
  setTimer?: (fn: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
};
type Hint = SpeechHint | "excitement" | "score watch";
type Draft = {
  start: RoundClock;
  end: RoundClock;
  startOffset: number;
  endOffset: number;
  objects: MediaInput[];
  bytes: number;
  duration: number;
  partial: boolean;
  hint?: Hint;
  watch?: ScoreWatchCut;
  actionMs?: number;
};
type Round = {
  start: RoundClock;
  startOffset: number;
  objects: MediaInput[];
  bytes: number;
  release: () => void;
  publisher?: Publisher;
  finishing: boolean;
  finishStarted?: RoundClock;
  hint?: Hint;
  watch?: ScoreWatchCut;
  actionMs?: number;
};
type Run = {
  abort: AbortController;
  stream?: MediaStream;
  release?: () => void;
  source?: RoundClock;
  round?: Round;
  drafts: Draft[];
  pending: Draft[];
  inflight?: Draft;
  sharedGoals: {startOffset:number;endOffset:number;watch?:ScoreWatchCut}[];
  timer?: ReturnType<typeof setTimeout>;
  listeners: (() => void)[];
  lastBaseline: RoundClock;
  firstQueued: boolean;
  ids: Map<string, number>;
  adjacentScore: ReturnType<typeof createAdjacentScoreCue>;
  lastLine?: SpokenLine;
};
const MIB = 1024 * 1024,
  MAX_LOCAL = 6 * MIB,
  ROUND = MOMENT_DRAFT_MS,
  OVERRUN = ROUND + 2000,
  MAX_DRAFT_BYTES = 3 * MIB - 65536,
  COOLDOWN = 60000;
/** Local draft ring; only selected drafts are submitted to the room. */
export function createClipMoments(deps: Dependencies) {
  const pacing = deps.pacing ?? ROUTINE_PACING, INTERVAL = pacing.baselineMs;
  const adBreak = () => { try { return pacing.suppressed?.() === true } catch { return false } };
  const blocked = (start:number,end:number) => { try { return pacing.blocked?.(start,end) === true } catch { return true } };
  const now = deps.now || (() => ({ mono: performance.now(), wall: Date.now() }));
  const budget=deps.budget??createClipPublicationBudget(pacing,now);
  const ordinary=(hint?:Hint)=>!hint||hint==='excitement'||pacing.keepRoomForGoals===true&&hint!=='goal'&&hint!=='score'&&hint!=='score watch';
  const set = deps.setTimer || ((fn, delay) => setTimeout(fn, delay)),
    clear = deps.clearTimer || ((id) => clearTimeout(id));
  let run: Run | undefined,
    pendingPublisher = false,
    pendingPublication = false,
    pendingPicker = false,
    lastEventSelection: RoundClock | undefined,
    detachedInflightBytes = 0;
  function valid(r: Run) {
    if (run !== r || r.abort.signal.aborted) return false;
    if (!deps.current()) {
      stop("The match room has ended. Automatic moments stopped.");
      return false;
    }
    return true;
  }
  const say = (s: string) => {
    try {
      deps.changed(s);
    } catch { /* UI cannot own capture. */ }
  };
  const source = (s: Source | undefined) => {
    try {
      deps.sourceChanged?.(s);
    } catch { /* Observer does not own capture. */ }
  };
  const total = (r: Run) =>
    (r.round?.bytes || 0) + r.drafts.reduce((n, x) => n + x.bytes, 0) + r.pending.reduce((n, x) =>
      n + x.bytes, 0) +
    (r.inflight?.bytes || 0);
  const expired = (d: Draft) => roundElapsed(d.start, now()) >= DRAFT_MAX_AGE_MS;
  function prune(r: Run) {
    r.drafts = r.drafts.filter((d) => !expired(d));
    r.pending = r.pending.filter((d) => !expired(d));
    while (r.drafts.length > 3) r.drafts.shift();
  }
  function stop(message = "Automatic moments stopped.") {
    const r = run;
    if (!r) return;
    run = undefined;
    if (r.timer !== undefined) clear(r.timer);
    r.abort.abort();
    source(undefined);
    for (const remove of r.listeners) remove();
    r.round?.release();
    r.release?.();
    r.drafts.length = 0;
    r.pending.length = 0;
    detachedInflightBytes = r.inflight?.bytes || 0;
    if (r.round) {
      const round = r.round;
      round.objects.length = 0;
      if (round.publisher && !round.finishing) {
        pendingPublisher = true;
        void round.publisher.stop().catch(() => {}).finally(() => {
          pendingPublisher = false;
        });
      }
    }
    say(message);
  }
  function fail(r: Run, error: unknown) {
    if (run === r) stop(error instanceof Error ? error.message : "Automatic moments stopped.");
  }
  function schedule(r: Run, delay: number) {
    if (r.timer !== undefined) clear(r.timer);
    r.timer = set(() => {
      r.timer = undefined;
      wake();
    }, Math.max(1, delay));
  }
  function select(r: Run, draft: Draft, reason: "baseline" | Hint) {
    prune(r);
    const low=ordinary(reason==="baseline"?undefined:reason);
    if (pacing.lowPriorityLimit!==undefined && !budget.canReserve(low,reason==="score watch")) return false;
    if (!valid(r) || expired(draft) || blocked(draft.startOffset,draft.endOffset))return false;
    if (!low && r.pending.length >= 2){
      const i=r.pending.findIndex(d=>ordinary(d.hint)||reason==='score watch'&&d.hint!=='score watch');
      if(i>=0)r.pending.splice(i,1);
    }
    if (
      r.pending.length >= 2 ||
      reason!=="baseline" && pacing.lowPriorityLimit===undefined && lastEventSelection &&
        roundElapsed(lastEventSelection, now()) < COOLDOWN
    ) return false;
    const index = r.drafts.indexOf(draft);
    if (index < 0) return false;
    r.drafts.splice(index, 1);
    draft.hint = reason === "baseline" ? undefined : reason;
    if(low)r.pending.push(draft);else r.pending.unshift(draft);
    r.firstQueued = true;
    // A selected event replaces this periodic beat; it does not add a second cadence.
    r.lastBaseline = now();
    if (!low || pacing.lowPriorityLimit===undefined && reason!=="baseline") lastEventSelection = now();
    say(
      reason === "baseline"
        ? "A recorded moment is queued for the room."
        : reason==="score watch" ? "The scoreboard selected a possible goal clip." : "An audio hint selected a recorded moment for the room.",
    );
    pump(r);
    return true;
  }
  function pump(r: Run) {
    if (!valid(r) || pendingPublication || r.inflight) return;
    if (adBreak()) { r.pending.length = 0; if (r.round) {r.round.hint=undefined;r.round.actionMs=undefined;r.round.watch=undefined;} return; }
    prune(r);
    if (!r.pending.length || !deps.ready()) return;
    const clock = now();
    while(pacing.lowPriorityLimit!==undefined && r.pending.length && ordinary(r.pending[0].hint) && !budget.canReserve(true))r.pending.shift();
    if(!r.pending.length)return;
    const index=r.pending.findIndex(draft=>budget.canReserve(ordinary(draft.hint),draft.hint==="score watch"));
    if (index<0) {
      say("Waiting for the next automatic clip allowance. Cards and chat continue.");
      return;
    }
    const capacity = deps.capacity(), draft = r.pending[index];
    const low=ordinary(draft.hint);
    if(blocked(draft.startOffset,draft.endOffset)||!coversAction(draft)){r.pending.splice(index,1);pump(r);return;}
    if (
      capacity.busy || draft.bytes + 65536 > CLIP_MAX_BYTES
    ) return;
    r.pending.splice(index,1);
    r.inflight = draft;
    pendingPublication = true;
    if(!budget.reserve(low,draft.hint==='score watch')){r.inflight=undefined;pendingPublication=false;return}
    const stamp = new Date(draft.start.wall).toISOString().replace(".000Z", "Z");
    const suffix = `${draft.hint==="score watch" ? " · Possible goal detected" : draft.hint ? ` · audio hint: ${draft.hint}` : ""}${draft.partial ? " · partial clip" : ""}`;
    const caption = `Recorded moment · ${stamp}${suffix}`.slice(0, 120);
    void (async () => {
      try {
        const committed=await deps.publish(caption, draft.objects, draft.duration, r.abort.signal,()=>valid(r)&&!adBreak()&&!blocked(draft.startOffset,draft.endOffset));
        if (valid(r)){
          if(committed&&(draft.hint==="goal"||draft.hint==="score watch")){
            r.sharedGoals.push({startOffset:draft.startOffset,endOffset:Math.min(draft.endOffset,draft.startOffset+draft.duration),watch:draft.watch});
            if(r.sharedGoals.length>256)r.sharedGoals.shift();
          }
          say(draft.hint==="score watch"?"Possible goal clip shared from the scoreboard.":"Recorded moment shared. Audio hints may be wrong.");
        }
      } catch {
        if (valid(r)) say("The selected moment could not be shared.");
      } finally {
        if (r.inflight === draft) r.inflight = undefined;
        pendingPublication = false;
        if (run !== r) detachedInflightBytes = 0;
        if (valid(r)) {
          pump(r);
          wake();
        }
      }
    })();
  }
  async function finish(r: Run, round: Round) {
    if (!valid(r) || r.round !== round || round.finishing) return;
    round.finishing = true;
    const end = now();
    round.finishStarted = end;
    round.release();
    schedule(r, 1000);
    try {
      if (!round.publisher) throw Error("Moment preparation took too long.");
      pendingPublisher = true;
      try {
        await round.publisher.stop();
      } finally {
        pendingPublisher = false;
      }
      if (!valid(r) || r.round !== round) return;
      const last = round.objects.at(-1), duration = last ? last.mediaStartMs + last.durationMs : 0;
      if (
        !Number.isFinite(duration) || duration <= 0 || duration > OVERRUN ||
        round.objects.length < 2
      ) throw Error("An incomplete moment was discarded.");
      const endOffset = Math.min(
          round.startOffset + OVERRUN,
          Math.max(round.startOffset, end.mono - r.source!.mono),
        ),
        draft: Draft = {
          start: round.start,
          end,
          startOffset: round.startOffset,
          endOffset,
          objects: round.objects,
          bytes: round.bytes,
          duration,
          partial: duration < ROUND - 100,
          hint: round.hint,watch:round.watch,actionMs:round.actionMs,
        };
      r.round = undefined;
      if(!coversAction(draft)){
        draft.hint=undefined;draft.watch=undefined;draft.actionMs=undefined;
        say('The recording ended before the suggested play. No goal clip was shared.');
      }
      r.drafts.push(draft);
      prune(r);
      const selectedByHint = !adBreak() && draft.hint && select(r, draft, draft.hint);
      if (pacing.routine !== false && !selectedByHint && !adBreak() && (!r.firstQueued ? !r.source || roundElapsed(r.source, end) >= Math.max(pacing.openingHoldMs, pacing.firstBaselineMs ?? 0) : roundElapsed(r.lastBaseline, end) >= INTERVAL)) {
        select(r, draft, "baseline");
      }
      if (valid(r)) void startRound(r);
    } catch (error) {
      if(valid(r) && error instanceof Error) deps.onEncoderFailure?.(error.message);
      fail(r, error);
    }
  }
  async function startRound(r: Run) {
    if (!valid(r) || !r.stream || r.round || pendingPublisher) return;
    try {
      prune(r);
      const clone = r.stream.clone();
      let release: () => void;
      try {
        release = ownCaptureTracks(clone);
      } catch (error) {
        for (const track of clone.getTracks()) track.stop();
        throw error;
      }
      const start = now(),
        round: Round = {
          start,
          startOffset: Math.max(0, start.mono - r.source!.mono),
          objects: [],
          bytes: 0,
          release,
          finishing: false,
        };
      r.round = round;
      schedule(r, ROUND);
      pendingPublisher = true;
      let publisher: Publisher;
      try {
        publisher = await deps.publisher(clone, {
          width: 640,
          height: 360,
          frameRate: 25,
          videoBitrate: 420000,
          audioBitrate: 96000,
          fragmentSeconds: 2,
          signal: r.abort.signal,
          onObject: async (object) => {
            if (!valid(r) || r.round !== round) {
              throw new DOMException("Moment cancelled", "AbortError");
            }
            if (!round.finishing && roundElapsed(round.start, now()) >= OVERRUN) {
              stop("A delayed recording was discarded. Automatic moments stopped.");
              throw Error("Moment overran");
            }
            prune(r);
            while (r.drafts.length && total(r) + object.bytes.length > MAX_LOCAL) {
              r.drafts.shift();
            }
            if (
              round.bytes + object.bytes.length > MAX_DRAFT_BYTES || total(r) + object.bytes.length > MAX_LOCAL || round.objects.length >= CLIP_MAX_OBJECTS
            ) {
              stop("The local moment memory limit was reached. Automatic moments stopped.");
              throw Error("Moment memory limit");
            }
            round.bytes += object.bytes.length;
            round.objects.push(object);
          },
          onState: (state, detail) => {
            if (
              valid(r) && r.round === round && !round.finishing &&
              (state === "error" || state === "capture-ended")
            ) { deps.onEncoderFailure?.(detail || ""); stop(detail || "Sharing ended. Automatic moments stopped."); }
          },
        });
        if (!valid(r) || r.round !== round) {
          release();
          await publisher.stop().catch(() => {});
          return;
        }
        round.publisher = publisher;
      } finally {
        pendingPublisher = false;
      }
      wake();
    } catch (error) {
      if(valid(r) && error instanceof Error) deps.onEncoderFailure?.(error.message);
      fail(r, error);
    }
  }
  function wake() {
    const r = run;
    if (!r) return;
    if (!valid(r)) {
      stop();
      return;
    }
    prune(r);
    pump(r);
    const round = r.round;
    if (round && !round.finishing) {
      const elapsed = roundElapsed(round.start, now());
      if (elapsed >= OVERRUN) {
        stop("A delayed recording was discarded. Automatic moments stopped.");
        return;
      }
      if (elapsed >= ROUND) {
        void finish(r, round);
        return;
      }
      schedule(r, ROUND - elapsed);
      return;
    }
    if (round?.finishing) {
      if (round.finishStarted && roundElapsed(round.finishStarted, now()) >= 15000) {
        stop("Moment finalization took too long. Automatic moments stopped.");
        return;
      }
      schedule(r, 1000);
      return;
    }
    if (!r.round && r.stream && !pendingPublisher) {
      void startRound(r);
      return;
    }
    schedule(r, 1000);
  }
  function start() {
    if (run || pendingPicker || pendingPublisher || pendingPublication) return;
    const clock = now(),
      r: Run = {
        abort: new AbortController(),
        drafts: [],
        sharedGoals: [],
        pending: [],
        listeners: [],
        lastBaseline: clock,
        firstQueued: false,
        ids: new Map(),
        adjacentScore: createAdjacentScoreCue(),
      };
    run = r;
    let selected: Promise<MediaStream>;
    pendingPicker = true;
    try {
      selected = deps.choose();
    } catch (error) {
      pendingPicker = false;
      fail(r, error);
      return;
    }
    say("Choose a tab or screen. Sharing stays active until you stop.");
    void selected.then((returned) => {
      pendingPicker = false;
      let release: () => void;
      try {
        release = ownCaptureTracks(returned);
      } catch (error) {
        for (const t of returned.getTracks()) t.stop();
        fail(r, error);
        return;
      }
      if (!valid(r)) {
        release();
        return;
      }
      r.release = release;
      try {
        r.stream = selectCaptureTracks(returned);
        for (const track of r.stream.getTracks()) {
          if (track.readyState !== "live") throw Error("Sharing ended. Automatic moments stopped.");
          const ended = () => {
            if (run === r) stop("Sharing ended. Automatic moments stopped.");
          };
          track.addEventListener("ended", ended, { once: true });
          r.listeners.push(() => track.removeEventListener("ended", ended));
        }
        r.source = now();
        r.lastBaseline = r.source;
        source({
          track: r.stream.getAudioTracks()[0],
          startedAt: r.source.mono,
          signal: r.abort.signal,
        });
        say("Recording short local drafts. Only selected moments are shared.");
        void startRound(r);
      } catch (error) {
        fail(r, error);
      }
    }, (error) => {
      pendingPicker = false;
      fail(r, error);
    });
  }
  function clearTranscriptContext(r: Run | undefined) {
    if (!r) return;
    r.adjacentScore.reset();
    r.lastLine = undefined;
  }
  function observeTranscript(entry: MomentTranscript) {
    const r = run;
    if (
      !r || !valid(r) || !r.source || !entry || typeof entry.id !== "string" || !entry.id ||
      entry.id.length > 128 || typeof entry.text !== "string" || entry.text.length > 500 ||
      !Number.isFinite(entry.startMs) || !Number.isFinite(entry.endMs) || entry.startMs < 0 ||
      entry.endMs <= entry.startMs
    ) { clearTranscriptContext(r); return; }
    const offset = Math.max(0, now().mono - r.source.mono);
    if (entry.endMs > offset + 1000 || offset - entry.endMs > 30000 || r.ids.has(entry.id)) { clearTranscriptContext(r); return; }
    r.ids.set(entry.id, offset);
    while (r.ids.size > 256) r.ids.delete(r.ids.keys().next().value!);
    if (deps.spokenCues?.() === false) { clearTranscriptContext(r); return; }
    const chanceCues = deps.chanceCues?.() === true;
    const individual:SpeechHint|undefined = momentSpeechHint(entry.text,chanceCues,entry,r.lastLine);
    r.lastLine = chanceCues ? {startMs:entry.startMs,endMs:entry.endMs,text:entry.text} : undefined;
    const suppressed = r.adjacentScore.suppressIndividual(entry, offset);
    const combined = r.adjacentScore.observe(entry, offset, !!individual);
    if (suppressed && (!individual || individual === "score" || individual === "goal")) return;
    const hint = individual || (combined ? "score" : undefined);
    if (!hint || adBreak() || (deps.fusedGoals?.() && (hint==='goal'||hint==='score'))) return;
    if (combined) entry = combined;
    selectInterval(r,entry,hint,offset);
  }
  // A late call can straddle two short recordings. The longer overlap may
  // contain only the celebration. Require the chosen one to include the play.
  function coversAction(draft:Draft){
    return draft.actionMs===undefined||draft.startOffset<=draft.actionMs&&
      draft.actionMs<Math.min(draft.endOffset,draft.startOffset+draft.duration);
  }
  function selectInterval(r:Run,entry:{startMs:number;endMs:number},hint:Hint,offset:number,watch?:ScoreWatchCut,actionMs?:number) {
    prune(r);
    let best: { overlap: number; draft?: Draft; round?: Round } | undefined;
    const consider = (start: number, end: number, candidate: { draft?: Draft; round?: Round }) => {
      if(actionMs!==undefined&&(actionMs<start||actionMs>=end))return;
      const overlap = Math.min(entry.endMs, end) - Math.max(entry.startMs, start);
      // Candidates are visited oldest first, so a tie chooses the newest.
      if (overlap > 0 && (!best || overlap >= best.overlap)) best = { overlap, ...candidate };
    };
    for (const draft of r.drafts) consider(draft.startOffset,Math.min(draft.endOffset,draft.startOffset+draft.duration),{draft});
    const round = r.round;
    if (round) {
      const endOffset = round.finishing && round.finishStarted
        ? Math.min(
          round.startOffset + OVERRUN,
          Math.max(round.startOffset, round.finishStarted.mono - r.source!.mono),
        )
        : offset;
      consider(round.startOffset, endOffset, { round });
    }
    if(best?.round){
      if(best.round.watch||best.round.actionMs!==undefined&&actionMs===undefined)return false;
      if(hint!=="excitement"||!best.round.hint||best.round.hint==="excitement"){
        best.round.hint=hint;best.round.watch=watch;best.round.actionMs=actionMs;return true;
      }
    }else if(best?.draft){
      const draft=best.draft;
      draft.watch=watch;draft.actionMs=actionMs;
      if(select(r,draft,hint))return true;
      draft.watch=undefined;draft.actionMs=undefined;
    }
    return false;
  }
  return {
    start,
    stop,
    wake,
    observeTranscript,
    observeFusedGoal(startMs:number,endMs:number,watch?:ScoreWatchCut,actionMs?:number){
      const r=run;
      if(!r?.source||!valid(r)||adBreak()||!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs<0||endMs<=startMs)return false;
      const offset=Math.max(0,now().mono-r.source.mono);
      // A voted score with an explicit play time has already passed the
      // parent recorder's retention limit. Only a surviving draft can match.
      const lateVote=!!watch&&actionMs!==undefined&&actionMs>=startMs&&actionMs<endMs&&offset-actionMs<=68_000;
      if(endMs>offset+1000||offset-endMs>38_000&&!lateVote)return false;
      const anchor=actionMs??(watch?(scoreWatchCall(watch)?.callMs??watch.lastOldMs)-r.source.mono:(startMs+endMs)/2);
      if(!Number.isFinite(anchor)||anchor<0||anchor>=offset)return false;
      if(watch){
        if(!budget.canReserve(false,true))return false;
        if(r.sharedGoals.some(clip=>{
          if(clip.startOffset>anchor-4000||clip.endOffset<anchor+4000)return false;
          if(clip.watch)return sameScoreTransition(clip.watch,watch);
          clip.watch=watch;return true;
        })||[r.round,r.inflight,...r.pending].some(d=>d?.watch&&sameScoreTransition(d.watch,watch)&&Math.abs(d.watch.lastOldMs-watch.lastOldMs)<24000))return false;
        // An already selected draft has left the ring. Upgrade its provenance before publishing.
        const pending=r.pending.find(d=>d.hint==='goal'&&!d.watch&&d.startOffset<=anchor-4000&&d.startOffset+d.duration>=anchor+4000);
        if(pending){pending.hint='score watch';pending.watch=watch;pending.actionMs=anchor;pump(r);return true}
      }
      return selectInterval(r,{startMs,endMs},watch?'score watch':'goal',offset,watch,anchor);
    },
    observeExcitement(startMs:number,endMs:number,hint:'chance'|'excitement'='excitement'){
      const r=run;if(!r||!valid(r)||!r.source||adBreak()||!budget.canReserve(true)||!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs<0||endMs<=startMs||endMs-startMs>30000)return false;
      const offset=Math.max(0,now().mono-r.source.mono);if(endMs>offset+1000||offset-endMs>30000)return false;
      selectInterval(r,{startMs,endMs},hint,offset);return true;
    },
    resetTranscriptContext(){clearTranscriptContext(run)},
    stats() {
      const r = run;
      return {
        active: !!r,
        picker: pendingPicker,
        drafts: r?.drafts.length || 0,
        pending: r?.pending.length || 0,
        retainedBytes: r ? total(r) : detachedInflightBytes,
        activeBytes: r?.round?.bytes || 0,
        publishing: pendingPublication,
        publisherPending: pendingPublisher,
        publicationReservations: budget.count(),
      };
    },
    get active() {
      return !!run;
    },
  };
}
