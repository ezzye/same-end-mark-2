import {createReachNotice} from './reach-notice';
import {joinRequestCopy} from './join-requests';
import {validSharedPost} from './shared-post-reference';
import {savedReferenceForLive} from './kept-page-share';
import {mountRoomDevices} from './room-devices';
import {preparePair,type DeviceKey} from './device-pairing';
import {mountKeptPage} from './kept-page-app';
import {composerAttachment} from './post-attach';
import {retryPageRenewal} from './kept-page-renewal';
import {openPruningJournal} from './kept-page-pruning';
import {renameOwnerPage,createPageOwner,deleteOwnerPage,openOwnerPage,openInvitedPage,privatePageLink,keeperShell,rememberKeeperAttachment,currentPageConnection,setPageConnection,onPageConnection,type PageConnection} from './persistent-page-entry';
import {pageHome} from './persistent-page-home';
import {limitPost} from './post-text';
import {createHistoricalPassages} from './historical-passages';
import {createWritingPositions} from './writing-position';
import {createRoomWritingHistory,type WritingHistoryEntry} from './room-writing-history';
import {createSavedFeedOrder, orderRoomHistory} from './room-feed-order';
import {observePostSound} from './host-post-sound';
import {createHostSharingState} from './host-sharing-state';
import {createVisualReadingPolicy} from './visual-reading-policy';
import {bindChatPrivacyNotice} from './chat-privacy-notice';
import {createProgrammeListingController} from './programme-listing';
import {createVideoPlaybackReport,videoDevice} from './video-playback-report';
import {qualifyClipDecode} from './clip-decode-qualification';
import {hostEditorGather} from './commentary-gather';
import {createStartupConfig} from './startup-config';
import {createRoomIceConfig,currentIceServers} from './ice-config';
import {createManifestDiscovery} from './manifest-discovery';
import {clipStartupMode,type ClipStartupMode} from './clip-startup-mode';

import {mountFootballGuide} from './football-guide';
import {mountSampleRoom} from './sample-room';
import {createUnifiedEntry} from './unified-entry';
import {createRoomShellView} from './room-shell-view';
import {updateMountedWatchStatus} from './social-player-status';
import {createClipOwnerBinding} from './clip-owner-binding';
import {createSignedFixtureSeam} from './signed-fixture-seam';
import {suspendMemberHistory} from './member-history-lifecycle';
import {restoreSignedMemberSnapshot} from './member-history-restore';
import {createMemberHistory} from './member-history';

import {createSelectedRepresentations,type ExportRepresentation} from './selected-representations';
import {createExportPermissionRoom} from './export-permission-room';
import {createSelectedMediaShare} from './selected-media-share';
import {createSelectedChatShare} from './selected-chat-share';
import {createSelectedEditorShare} from './selected-editor-share';
import {keyMomentClips} from './key-moment-clips';
import {preferUploadObject} from './upload-object-priority';
import {pictureNeedsObjectBandwidth} from './stream-readiness';
import {invitationSessionKey} from './invitation-session';
import {createRoomInvitations} from './room-invitations';
import type {BreakMode} from './stream-break';
import {scoreLine,scoreSampleForEvent} from './score-line';
import {createLocalScoreEvidence} from './local-score-evidence';
import {editorShareCaption} from './editor-share-caption';
import {createOwnerRoomStore,matchesOwnerSigningKey} from './owner-room-store';
import {createAudioExcitement} from './audio-excitement';
import {createCrowdBed} from './crowd-bed';
import {RICHER_PACING,dramaSoundCue,highlightPacing} from './clip-policy';
import {isFootballMomentCue} from './moment-speech-hint';
import {programmeTranscriptionConfig, requestProgrammeSpeech} from './programme-transcription';
import {callMatchesScoreFrames,coveredByScoreClip,scoreCandidateDue,scoreClipWanted,type ScoreClipEvidence} from './score-candidate-policy';
import {summaryStory} from './summary-story';
import {feedKeptNote} from './feed-note';
import {createMomentPictureBudget} from './moment-picture-budget';
import {breakCueIn,type BreakCue} from './break-cue';
import {createScoreHighlightDelivery, SCORE_HIGHLIGHT_LIFETIME_MS} from './score-highlight-delivery';
import type {ScoreChangeReading, ScreenScoreObservation} from './score-change-detector';
import {createProgrammeEventFusion,type ProgrammeEvent,type ProgrammeEventInput} from './programme-event-fusion';
import {createDramaScreen} from './drama-screen';
import {createFootballPictureClock} from './football-picture';
import {createScoreWatch,scoreWatchCall,scoreWatchProgress,type ScoreWatchChange} from './score-watch';
import {createScreenReading,currentScreenGraphic,screenReadingText,appendScreenReadingDraft,cropScreenReadingFrame,type ScoreRibbonHint,type ScreenReadingEngine} from './screen-reading';
import {OCR_RUNTIME} from '../ocr-assets.mjs';
import type {CommentaryEntry} from './commentary-room';
import {commentaryPublishable,reportingCommentary} from './public-narrative';
import {createReportDesk} from './report-desk';
import {createRoomQuestions,isEditorQuestion,ROOM_VOICE} from './room-questions';
import {nextReportPlaceCheck,reportPlace} from './report-place';
import {cleanAnswer,isReportPlaceholder} from '../report-contract.mjs';
import {createDurableViewing,type ViewingAnchor} from './durable-viewing-state';
import {awaitOpenRecoverySocket, awaitRecoveryWelcome, awaitRoomSwitchWelcome, isRecoveryAccessDenied,
 RoomAdmissionError, STARTUP_CONTROL_LIMITS, type RecoveryWelcome} from './recovery-socket';
import {createSocialPlaybackAuthority} from './social-playback-authority';
import {createSocialAudioPreparation} from './social-audio-preparation';
import {archiveTerminalQualification} from './archive-terminal-qualification';
import {readOwnVerifiedArchiveObject} from './app-audio-archive-local-read';
import {createArchiveProofDemand} from './archive-proof-demand';
import {archiveRangeQualification} from './archive-range-qualification';
import {createTransferDashboard,type TransferSnapshot} from './transfer-dashboard';
import {createHostSoundIntent,forwardOwnHostAudioHead,hostLiveStartReady,hostMonitorSupported} from './host-sound-intent';
import {createRetainedTabSoundHold,createSharedTabSound} from './shared-tab-sound';
import {displayCaptureOptions} from './display-capture-options';
import {createHostDeskView,deskTiles,type DeskGuest,type DeskTile} from './host-desk';
import {createDeskRoom,deskKindWords,type DeskSourceKind} from './desk-room';
import {cameraOptions,cameraPossible,captureWords,chooseCamera,displayPossible,listCameras,type CameraOption,nextCamera,parseCameraChoice,sourceName,sourceStart,type CaptureKind} from './camera-capture';
import {createFileShare,filePossible} from './file-capture';
import {DAY_ROOM_HOURS, ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {collectExpiredClips} from './clip-storage';
import {collectExpiredProgrammeStills, collectExpiredRoomFeedState, openSocialFeedDisk} from './social-feed-disk';
import type {RoomTextCopy,RoomTextEntry} from './room-text-storage';
import {createClipStorageDefault,createClipStoragePreference} from './clip-storage-default';
import {createRoomAudioArchive, type RoomArchiveStatus} from './room-audio-archive';
import {repairArchiveCursor} from './app-audio-archive-repair';
import {createArchiveFirstGapObserver,dispatchArchiveChat,guardedArchiveImport,archiveRestoreDisposition,validateArchiveMembershipDelta,validateStagedArchiveMembership,runBoundedArchiveRepair} from './app-audio-archive-lifecycle';
import type {ArchiveCursor,ArchiveRecord,ArchiveGroup} from './audio-archive-contract';
import {createAudioArchiveSession} from './audio-archive-session';
import {createAudioArchiveTransport} from './audio-archive-room';
import {openAudioArchiveStore} from './audio-archive-store';
import {packAudioRenditionDescriptor, type AudioMediaTuple} from './live-audio-rendition-contract';
import {deriveProgrammeAudioIntent} from './programme-audio-intent';
import {roomCreationError,shareTabAndCreateRoom} from './share-tab-room';
import {createRoomHome} from './room-home';
import {createAppTabs} from './app-tabs';
import {createPersonStore} from './person-store';
import {createFollowStore} from './follow-store';
import {openFollowRequest,proveOwner,provedOwner,sealFollow,signFollowAcceptance,verifyFollowAcceptance} from './follow-proof';
import {createFollowerRooms} from './follower-rooms';
import {createFollowerRemovalSync} from './follower-removal-sync';
import {createReporter,reportPosts} from './report';
import {createOwnerPage} from './owner-page';
import {createSitePages} from './site-pages';
import {sayWhen} from './local-time';
import {createTellFollowers,createTellMe} from './tell-me';
import {createPeopleLists} from './people-lists';
import {createPersonView,personCopy} from './person-view';
import {createTimeZoneView} from './time-zone-view';
import {createHomePlans} from './home-plans';
import {ticketHash} from './plan-invite';
import {createPlanGuests} from './plan-guests';
import {createGuestPanels} from './plan-guests-view';
import {createInvitationPage, invitationCopy} from './invitation-page';
import {parseInvitationLink} from './plan-invite';
import {startShareDownload,openShareLink} from './share-download';
import {hereCopy,whoIsHere} from './room-presence';
import {createRoomMembershipReader, isRoomPeer} from './room-membership';
import {mountRoomDirectory} from './room-directory';
import {createDirectoryCoverPublisher} from './directory-cover-publisher';
import {mountHostRoomAccess} from './room-access';
import {parsePublicRoomRoute,parseDirectRoomLink,directRoomLink,shortPageLink,parseShortPageLink,roomEntryUrl,roomInvitationLimit} from './public-room-link';
import {keeperRelease,showKeeperRelease} from './keeper-release';
import {androidShell,androidShellVersion,createShellKeeping} from './keeper-shell';
import {createScreenAwake} from './screen-awake';
import {createLocalKeep} from './local-keep';
import {ownShareReference,clipShareReference,editorPostReference} from './shared-post-reference';
import {directViewerSession,prepareDirectViewerSession,clearDirectViewerSession} from './direct-viewer-session';
import {createTranscriptEventSelection} from './transcript-event-selection';
import {createLocalEventProvenance} from './local-event-provenance';
import {readControlOrigin,roomRequestUrl} from './control-origin';
import {createComposerScrollReserve} from './composer-scroll-reserve';
import {createRoomComposerLayout} from './room-composer-layout';
import {createChatPanel} from './chat-panel';
import {createVoiceRoom} from './voice-room';
import {createVoiceView} from './voice-view';
import {readableViewport,visibleMediaFraction,targetUnobscured,correctReadableScroll} from './readable-viewport';
import {stillId,stillParentId} from './clip-still-contract';
import {RoomDeliveryPolicy} from './room-delivery-policy';
import {createClipRepresentationWindow} from './clip-representation-policy';
import {createClipRenditionController} from './clip-rendition-controller';
import {selectMediaRung,type MediaPreference} from './media-ladder-selection';
import {createMediaLadderCloudClient} from './media-ladder-cloud-client';
import {createMediaLadderControlClient} from './media-ladder-control-client';
import {createClipRenditionExperiment} from './clip-rendition-experiment';
import {renditionWorkerAsset} from '../rendition-assets.mjs';
import {createHostRenditionAudioGate} from './host-rendition-audio-gate';
import {createSourceSpeechReadiness} from './source-speech-readiness';
import {createClipAudioAssets,type AudioRestoreUpdate} from './clip-audio-assets';
import {createClipAudioAssetController} from './clip-audio-asset-controller';
import {createClipAudioPlayer} from './clip-audio-player';
import {earlierAudioStatus, finishedPictureStatus, playingPictureStatus, returnToSoundCopy, soundControlCopy, sourceSoundStatus} from './programme-status';
import {createProgrammePlayback, type ClipKind, type PreservedEnvelope} from './programme-playback';
import {createProgrammePositions, formatProgrammeAge, formatRecordingWindow, positionForClip} from './programme-position';
import {createLiveAudioRoom} from './live-audio-room';
import {createRetainedClockHealth,needsRetainedReception,retainedNativeHealth,retainedTerminalConsumed,retainedHeadForIdentity} from './app-retained-health';
import {createRetainedNotifier} from './app-retained-notify';
import {retainedFetch} from './app-retained-fetch';
import {createRetainedProgrammeAudioBridge} from './retained-programme-audio-bridge';
import {createAdaptiveRetainedAudio} from './adaptive-retained-audio';
import {createRetainedSourceChoice} from './retained-source-choice';
import {subscribeRetainedAudio} from './app-retained-subscription';
type RetainedRoomAudio = ReturnType<typeof createRetainedProgrammeAudioBridge> | ReturnType<typeof createAdaptiveRetainedAudio>;
import {PROGRAMME_AUDIO_SOURCE_ENVELOPE} from './programme-audio-envelope';
import {createLiveAudioViewer,liveReturnPosition} from './live-audio-viewer';
import {createAppProgrammeAudioOwner,finishProgrammeAudioCapture} from './app-programme-audio';
import {createLiveAudioRenditionSlot} from './live-audio-rendition-slot';
import {LiveAudioRenditionPolicy} from './live-audio-policy';
import {LiveAudioControlCost} from './live-audio-cost';
import {StreamingAudioRemux} from './experimental-audio';
import type {CaptureRecording} from './clip-context-moments';
import {createStreamDirector} from './stream-director';
import {createStreamVideoFocus} from './stream-video-focus';
import {createStreamScrollIntent} from './stream-scroll-intent';
import {createStreamControlHold} from './stream-control-hold';
import {directorVersionMatches} from './stream-director-policy';
import {createDirectorScroll} from './director-scroll';
import {CLIP_ROOM_WAIT,createClipViewer, type ClipReadyProof} from './clip-viewer';
import {createProgrammeMediaControls, formatClipPosition, type ClipIdentity} from './programme-media-controls';
import {createClipCardStage} from './clip-card-stage';
import {createMediaAnchoring,automaticFollowingEligible} from './media-anchoring';
import {createClipReplayRoom} from './clip-replay-room';
import {clipPresentation,goalClipCandidate,pictureOnlyGoal,matchClipLabel,sharedClipTime} from './clip-presentation';
import {createProgrammeStillCapture,RICHER_STILL_PACING,momentStillPacing} from './programme-still-capture';
import {programmeStillScoreAt,programmeStillTeamsAt,reportingPhotoCaption} from './programme-still-caption';
import {createProgrammeStillRoom} from './programme-still-room';
import {createProgrammeStillViewer} from './programme-still-viewer';
import type {ProgrammeStillCard} from './programme-still-contract';
import {matchesPublishedPhoto} from './programme-still-export';
import {createProgrammePhotoSelection,type ProgrammePhotoRepresentation} from './selected-programme-still-share';
import {programmeStillShareReference,programmeStillIdFromReference} from './shared-post-reference';
import {createClipStillRoom} from './clip-still-room';
import {createClipStillController} from './clip-still-controller';
import {captureClipFocus, type ClipFocus} from './clip-focus';
import {createClipPictureViewer} from './clip-picture-viewer';
import {createClipEnrichmentReader} from './clip-enrichment-reader';
import {chooseClipDescription,reportingClipDescription} from './clip-caption-binding';
import type {ClipCard} from './clip-contract';
import {createMatchRoom} from './match-room';
import {createMatchContextView} from './match-context-view';
import {createRoomMessageBudget} from './room-message-budget';
import {createClipCaptionController} from './clip-caption-controller';
import {createClipCaptionRoom} from './clip-caption-room';
import {createAiRequestQueue} from './ai-request-queue';
import {createCommentaryRoom} from './commentary-room';
import {createEditorClipSource} from './editor-clip-source';
import {createCommentaryController} from './commentary-controller';
import {editorStory,editorBrief} from './editor-context';
import {storySoFar} from './story-so-far';
import {keepReplayInView} from './replay-layout';
import {createTranscriptLifetime} from './transcript-lifetime';
import {createLiveTranscriptPublisher} from './live-transcript-publisher';
import {prepareLocalTranscriber,localTranscriberPrepared,localTranscriberSupported,speechCaptureSupported,createLocalTranscriber} from './local-transcriber';
import {createTranscriptRoom,type TranscriptEntry} from './transcript-room';
import type {EditorPost} from './commentary-contract';
import {createClipContextMoments, type ClipLocalContext} from './clip-context-moments';
import {bindSourceNote} from './source-note-input';
import {createTranscriptCueContext} from './transcript-cue-context';
import {createStoryConnection} from './story-connection';
import {createRoomTimeline} from './room-timeline';
import {buildReceivedRecap} from './received-recap';
import {createCatchUpView} from './catch-up-view';
import {createTimelineView} from './timeline-view';
import {chooseTemplate} from './grid-page';
import {checkRoomName,isPlaceholderName,readRoomTitle} from './room-name';
import {createGridView} from './grid-view';
import {createClipRoom} from './clip-room';
import {createEarlyDescription} from './early-description';
import {startChatKeepalive} from './chat-keepalive';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {createRoomFeed} from './room-feed';
import {createMemberPostWrites} from './member-post-writes';
import {createPreviewPictureWatchdog, type PictureObservation} from './preview-picture-watchdog';
import {createDeliveryHealth, combinedDemand, droppedFrames, healthReport, type Health} from './delivery-health';
import {createSignalQueue,classifyUntypedMessage,type SignalQueueErrorDetail} from './signal-queue';
import {picturePreset,type PicturePreset} from './picture-presets';
import {declaredSoundProfile,profileNotice} from './capture-profile';
import {checkViewerCapabilities,checkRoomCapabilities,selectMediaSource,ViewingUnavailableError} from './viewing-capability';
import {enableTrace, trace, traceSnapshot} from './pipeline-trace';
import {createPeerEngine} from './peer-engine';
import {createSharedSendArbiter} from './shared-send-arbiter';
import {createPeerEngineV2} from './peer-engine-v2';
import {createIndependentSource} from './independent-source';
import {createIndependentViewer} from './independent-viewer';
import {INDEPENDENT_AUDIO_PROFILE} from './contracts-v2';
import {classifyPictureEnding} from './source-ending';
import {startPublisher} from './media-source';
import {createCaptureHealthMonitor, type CaptureHealth} from './capture-health';
import {createPlayout} from './playout';
import {abortReason,CaptureEndedError,createCaptureLifetime,selectCaptureTracks,ownCaptureTracks,type CaptureLifetime} from './capture-lifetime';
import {createEdgeStreamRoom} from './edge-stream-room';
import {createEdgeStreamCapture} from './edge-stream-capture';
import {createClipPictureRate} from './clip-picture-rate';
import {startDualPicturePublisher,livePictureClock} from './dual-picture-publisher';
import {createStreamViewer,type StreamViewerSnapshot} from './stream-viewer';
import {readStreamingConfig} from './streaming-config';
import {createFollowQuestionSetting,savedFollowQuestion} from './follow-question';
import {createInvitedFollow} from './invited-follow';
import {cleanNickname} from './nickname';
import {createWebSourceFetcher,createWebSourceUploader,validWebSourcePlace} from './web-source';
import {createSourceIdentity,randomKey,signHead,verifyHead} from './authority';
import {createInviteEntry,isCompleteInvitation,pastedInviteEntry,swarmLabel} from './invite-entry';
import {createInviteEntryView} from './invite-entry-view';
import {observeMediaPlaying} from './media-playing-evidence';
import {readVideoPreparationPreference,saveVideoPreparationPreference,type VideoPreparationPreference} from './video-preparation-preferences';
import type {PeerEngine,PeerOptions,PeerInfo,Publisher,PublisherOptions,Playout,LiveHead,ObjectDescriptor,MediaInput,MuxedTimingStatus} from './contracts';

// Refuse embedded use before reading invitation fragments or starting requests.
if (window.top !== window.self) {
 document.body.textContent='Same End must be opened directly in its own browser tab.';
 throw Error('Embedded Same End is not supported');
}
let controlOrigin:string;
try { controlOrigin=readControlOrigin(document.querySelector<HTMLMetaElement>('meta[name="same-end-control-origin"]')?.content ?? ''); }
catch { document.body.textContent='Same End configuration is invalid. Please contact the room organiser.'; throw Error('Invalid Same End control origin configuration'); }

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
let keptPage:ReturnType<typeof mountKeptPage>|undefined;
const postAttachment=composerAttachment({add:$<HTMLButtonElement>('post-add'),file:$<HTMLInputElement>('post-file'),status:$('post-status'),asks:$('page-asks')},{
 scope:()=>keptPage?.attachmentScope(),
 post:async(scope,id,words,media)=>{
  if(nicknameNeeded())return false;
  const name=person.postingAs();
  const sent=await keptPage?.share(scope,id,name,words,media);
  if(sent)person.chose(name);
  return sent??false;
 },
 decide:(key,add)=>keptPage?.decide(key,add)??Promise.resolve(false),
});
let savedPlaying:HTMLMediaElement|null=null;
const roomShell=createRoomShellView(document);
const personStore=createPersonStore();
const peopleSection=(list:string)=>({section:$('people-'+list),list:$('people-'+list+'-list')});
let config:Config;
let followerRemoval:ReturnType<typeof createFollowerRemovalSync>|undefined;
const follows=createFollowStore({changed:()=>peopleLists.render()});
const peopleLists=createPeopleLists(follows,{followers:peopleSection('followers'),following:peopleSection('following'),blocked:peopleSection('blocked')},
 person=>reporter.open({kind:'person',person:person.key,name:person.nickname,...(role&&roomId?{roomId}:{})}),()=>config?.report===1,()=>followerRemoval?.removed());
void follows.load();
const person=createPersonView({store:personStore,composerInput:$<HTMLInputElement>('chat-name'),composerField:$('chat-name-field'),
 line:$('person-line'),renameButton:$<HTMLButtonElement>('person-rename'),form:$<HTMLFormElement>('person-form'),input:$<HTMLInputElement>('person-nickname')});
let redrawPlans=()=>{};
const timeZone=createTimeZoneView({store:personStore,select:$<HTMLSelectElement>('person-zone'),changed:()=>redrawPlans()});
// Room participants automatically help forward verified media, including on mobile data.
const storageOptIn=$<HTMLInputElement>('clip-storage-opt-in');if(storageOptIn)storageOptIn.checked=false;
const forwardingControl=$<HTMLInputElement>('forwarding');
const forwardingPreference='same-end-forwarding';
if(forwardingControl){
 forwardingControl.defaultChecked=true;
 try{
  const saved=localStorage.getItem(forwardingPreference);
  if(saved==='off'||saved==='on')forwardingControl.checked=saved==='on';
 }catch{/* Keep the current choice when storage is unavailable. */}
}
const edgeConfig=readStreamingConfig();
// The page beside the stream keeps only the moments (ADR-130).
const highlights=edgeConfig.highlights;
function showFeedKeptNote(){const note=document.getElementById('feed-kept-note');if(!note)return;const text=feedKeptNote(highlights,programmeListing.profile());if(note.textContent!==text)note.textContent=text;note.hidden=!text}
const edgeDevice=()=>navigator.maxTouchPoints>0&&matchMedia('(pointer: coarse)').matches?'phone' as const:'laptop' as const;
const edgeCapture=createEdgeStreamCapture();
let edgeRoom:ReturnType<typeof createEdgeStreamRoom>|undefined,edgePlayer:ReturnType<typeof createStreamViewer>|undefined;
// This visit survives a same-room network reconnection, but never a departure.
let guestPictureIntent:{paused:boolean;muted:boolean}|undefined;
// Leave room for initial playback and a refill. A deep moving buffer also
// leaves one piece between signed live lookahead requests on the same link.
let pictureHoldsAutomatic=false, liveHoldsVideo=false,livePictureAvailable=false;
const holdAutomaticFeedTransfers=()=>highlights.enabled&&pictureHoldsAutomatic;
function setPictureDeliveryPriority(state?: StreamViewerSnapshot) {
 const needsLink=!!state&&pictureNeedsObjectBandwidth(state,edgeConfig.fragmentSeconds);
 const playingHere=state?.playing===true&&!state.stalled&&!state.away&&!state.pausedByUser&&!state.breakSoundChosen&&state.breakMode!=='words';
 // A receiver can be waiting for the next signed fragment or its scheduled
 // retry with no fetch currently open. Keep that capacity ready for video.
 // A missing decoder header leaves automatic media on hold. Let a chosen
 // clip use idle time while the header itself still takes priority in flight.
 engine?.setLiveObjectCapacity?.(role==='host'||state?.waitingForHeader?'idle':needsLink?'reserved':playingHere?(state.hasPlaybackReserve?'deep':'spare'):'idle');
 const holdMedia=edgeConfig.posts.holdAutomaticWhilePictureWorks&&needsLink;
 const holdVideo=edgeConfig.posts.holdAutomaticVideoWhileLive&&needsLink;
 const available=state?.available===true;
 if(holdMedia===pictureHoldsAutomatic&&holdVideo===liveHoldsVideo&&available===livePictureAvailable)return;
 pictureHoldsAutomatic=holdMedia;
 liveHoldsVideo=holdVideo;
 livePictureAvailable=available;
 viewer.setAutomaticHeld(holdMedia||holdVideo,'picture');
 keptPage?.deliveryChanged();
}
// Private by default (ADR-127). Until the coordinator says the owner gave the undertakings, nothing in a room offers a
// way to take posts outside it: no Share, no Send video, no download, no member or post links.
let roomSharingUnlocked=false,exportChoice:boolean|undefined;
const roomSharingAllowed=()=>!!config&&(config.roomUndertakings!==1||roomSharingUnlocked);
/** The owner's consent to sharing outside the room follows the room's level: off and fixed in a private room, on when one is unlocked. */
function setExportConsent(allowed:boolean){
 const consent=document.getElementById('clip-export-opt-in') as HTMLInputElement|null,entry=document.getElementById('entry-export') as HTMLInputElement|null;
 if(!consent)return;
 // The owner's own choice is remembered across a locked spell, so unlocking restores it and never overrides an explicit off.
 const wasLocked=consent.disabled;
 if(!allowed&&!wasLocked)exportChoice=consent.checked;
 const next=allowed&&(wasLocked?exportChoice??true:consent.checked);
 consent.disabled=!allowed;if(entry)entry.disabled=!allowed;
 if(next!==consent.checked){consent.checked=next;consent.dispatchEvent?.(new Event('change',{bubbles:true}))}
}
function applyRoomAccess(value:unknown,owner:boolean){
 // The undertaking is irreversible for this room. A delayed welcome or membership refresh may still show it as private.
 if(value&&typeof value==='object'&&(value as {unlocked?:unknown}).unlocked===true)roomSharingUnlocked=true;
 document.body?.classList?.toggle?.('room-private',!roomSharingAllowed());
 if(owner)setExportConsent(roomSharingAllowed());
 if(!roomSharingAllowed()){
  closeRoomSharePanels();
  if(!owner)clearManualRoomLink();
 }
 updateUnifiedInvite();
}
function clearRoomAccess(){
 roomSharingUnlocked=false;
 // Nothing offers sharing outside a room until a room says it is unlocked, including a kept page read with nobody connected.
 document.body?.classList?.toggle?.('room-private',!roomSharingAllowed());
}
let edgeAudible=false;
function edgeForwarding(){
 const network=(navigator as Navigator&{connection?:{type?:string;saveData?:boolean}}).connection;
 return role==='host'||selectedForwarding()&&(!document.hidden||edgeDevice()==='laptop')&&
   (edgeConfig.serveOnMobileData||network?.type!=='cellular'&&!network?.saveData);
}
const selectedForwarding=()=>forwardingControl?.checked ?? true;
const shellKeeping=createShellKeeping();
function updateAndroidKeeping(){
 if(!androidShell())return;
 const page=currentPageConnection();
 shellKeeping.tell(!!page&&(!!page.privateKey||selectedForwarding()),$('unified-room-name')?.textContent?.trim()||'');
}
forwardingControl?.addEventListener('change',()=>{
 try{localStorage.setItem(forwardingPreference,forwardingControl.checked?'on':'off');}catch{/* This tab still respects the choice. */}
 archiveSession?.forwardingChanged();edgeRoom?.forwardingChanged();
});
let player=$<HTMLVideoElement>('player');const preview=$<HTMLVideoElement>('preview');
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const limit=<T>(p:Promise<T>,label:string,ms=15000)=>new Promise<T>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(label+' timed out')),ms);p.then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)})});
/**
 * The store behind a CDN that helps a room carry its stream, when the room service offers one (web-source.ts).
 * The host asks the room service for an address for each fragment, with the room's host token; a viewer only reads.
 */
function liveWebSource(host:boolean,signal:AbortSignal){
 const place=config.webSource;
 if(!validWebSourcePlace(place))return undefined;
 const hostRoom=roomId,hostToken=token;
 return host
  ? {lifetimeSeconds:place.lifetimeSeconds,listed:()=>hostRoomAccess.listed(hostRoom),upload:createWebSourceUploader({sign:async(sha256,bytes,uploadSignal)=>{
      const {response,data}=await roomRequest('/api/web-source',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({roomId:hostRoom,hostToken,sha256,bytes}),redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'},AbortSignal.any([signal,uploadSignal]));
      if(!response.ok||typeof data?.url!=='string'||typeof data?.contentType!=='string'||typeof data?.checksumSha256!=='string')throw Error('Web source unavailable');
      return {url:data.url,contentType:data.contentType,checksumSha256:data.checksumSha256};}})}
  : {lifetimeSeconds:place.lifetimeSeconds,fetch:createWebSourceFetcher({place,
     onVerified:config.testMode?(window as Window & {__sameEndLabFragmentReads?:{record:(sha256:string)=>void}}).__sameEndLabFragmentReads?.record:undefined})};
}
async function roomRequest(path:string,init:RequestInit,signal:AbortSignal){
 const request=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,onAbort:()=>void=()=>{};
 const cancelled=new Promise<never>((_,reject)=>{onAbort=()=>{request.abort();reject(new DOMException('Room request cancelled','AbortError'))};signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();timer=setTimeout(()=>{request.abort();reject(Error('The room request timed out. Please try again.'))},15000)});
 try{return await Promise.race([(async()=>{const response=await fetch(roomRequestUrl(path,controlOrigin),{...init,signal:request.signal});const data=await response.json();return {response,data}})(),cancelled])}
 catch(error){if(signal.aborted)throw abortReason(signal);throw error}
 finally{clearTimeout(timer);signal.removeEventListener('abort',onAbort)}
}
type Config={webSource?:unknown;transcription?:unknown;ownerPage?:1;report?:1;contact?:string;company?:{number?:string;place?:string;office?:string};pushKey?:string;persistentPages?:1;directoryCover?:1;membershipPages?:1;roomSharing?:1;roomAwayListing?:1;roomUndertakings?:1;approvalEntry?:1;roomLifetimeHours?:number;publisherLadderIndex?:2;mediaLadder?:{version:2;storageOrigin:string};holderLookup?:1;audioDeliveryPolicy?:unknown;deliveryPolicy?:unknown;renditionWorker?:unknown;testMode:boolean;publicCreation?:boolean;signalPath?:string;signalUrl?:string;socketAuth?:'ticket';viewerResume?:boolean;publisherAuthority?:number;memberHistory?:number;publisherPostIndex?:number;publisherPostPerSource?:32;publisherCaptionIndex?:1;publisherRenditionIndex?:1;publisherAudioIndex?:1;publisherStillIndex?:1;roomChatVersion?:number;chatRoomProfile?:string;commentary?:{available:boolean;url:string;intervalMs?:number;maxRequests?:number;requestPolicy?:'unmetered';editor?:1;richerFeed?:1;reports?:1;/** The report writer takes summary: 'half' or 'full' (ADR-130). */summaries?:1}};
function validConfig(value:unknown): value is Config {
 if(!value || typeof value!=='object')return false;
 const c=value as Record<string,unknown>;
 if(c.approvalEntry!==undefined&&c.approvalEntry!==1)return false;
 if(c.pushKey!==undefined&&(typeof c.pushKey!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(c.pushKey)))return false;
 if((c.persistentPages!==undefined&&c.persistentPages!==1)||(c.directoryCover!==undefined&&c.directoryCover!==1)||(c.holderLookup!==undefined&&c.holderLookup!==1)||(c.roomAwayListing!==undefined&&c.roomAwayListing!==1)||typeof c.testMode!=='boolean' || (c.publicCreation!==undefined && typeof c.publicCreation!=='boolean') || (c.membershipPages!==undefined && c.membershipPages!==1) || (c.socketAuth!==undefined && c.socketAuth!=='ticket') || (c.viewerResume!==undefined && typeof c.viewerResume!=='boolean') || (c.publisherAuthority!==undefined && c.publisherAuthority!==1) || (c.memberHistory!==undefined && c.memberHistory!==1) || (c.publisherPostIndex!==undefined && c.publisherPostIndex!==1) || (c.publisherPostPerSource!==undefined && c.publisherPostPerSource!==32) || (c.publisherCaptionIndex!==undefined && c.publisherCaptionIndex!==1) || (c.publisherRenditionIndex!==undefined && c.publisherRenditionIndex!==1) || (c.publisherAudioIndex!==undefined && c.publisherAudioIndex!==1) || (c.publisherStillIndex!==undefined && c.publisherStillIndex!==1) || (c.roomChatVersion!==undefined && (!Number.isSafeInteger(c.roomChatVersion) || (c.roomChatVersion as number)<1)) || (c.chatRoomProfile!==undefined && typeof c.chatRoomProfile!=='string'))return false;
 if(c.commentary!==undefined){const a=c.commentary as Record<string,unknown>;if(!a||typeof a!=='object'||typeof a.available!=='boolean'||typeof a.url!=='string'||(a.editor!==undefined&&a.editor!==1)||(a.richerFeed!==undefined&&a.richerFeed!==1)||(a.reports!==undefined&&a.reports!==1))return false;try{const u=new URL(a.url,location.origin);if(u.username||u.password||u.hash||u.search||!((u.origin===location.origin&&u.pathname==='/api/commentary')||(u.protocol==='https:'&&/^[a-z0-9]+\.lambda-url\.eu-west-1\.on\.aws$/.test(u.hostname)&&u.pathname==='/')))return false}catch{return false}}
 if(c.publisherLadderIndex!==undefined&&c.publisherLadderIndex!==2)return false;
 if(c.mediaLadder!==undefined){const v=c.mediaLadder as any;try{const u=new URL(v.storageOrigin);if(v.version!==2||u.protocol!=='https:'||u.origin!==v.storageOrigin||u.username||u.password||!/^[-a-z0-9]+\.s3\.[a-z0-9-]+\.amazonaws\.com$/.test(u.hostname))return false}catch{return false}}
 const validUrl=()=>{if(typeof c.signalUrl!=='string' || !c.signalUrl.trim())return false;try{const u=new URL(c.signalUrl);return (u.protocol==='wss:' || (u.protocol==='ws:' && location.protocol!=='https:')) && !!u.hostname && !u.username && !u.password && !u.hash}catch{return false}};
 const validPath=()=>{if(typeof c.signalPath!=='string' || !c.signalPath.startsWith('/') || c.signalPath.startsWith('//') || c.signalPath.includes('#') || c.signalPath.includes('\\'))return false;try{return new URL(c.signalPath,location.origin).origin===location.origin}catch{return false}};
 return (c.signalUrl===undefined || validUrl()) && (c.signalPath===undefined || validPath()) && (validUrl() || validPath());
}

let cloudLadderControl:ReturnType<typeof createMediaLadderControlClient>|undefined;
function mediaPreference():MediaPreference{const value=$<HTMLSelectElement>('media-quality')?.value;return value==='less-data'||value==='best-picture'?value:'auto'}
function cloudLadderEnabled(){return !!config?.mediaLadder&&!!cloudLadderControl&&$<HTMLInputElement>('cloud-ladder-enabled')?.checked===true}
let clipStartupModeForRoom:ClipStartupMode='baseline';
let manifestDiscovery:ReturnType<typeof createManifestDiscovery>|undefined,manifestScanQueued=false;
function observeHolder(card:ClipCard,peer:string,via:'peer'|'tracker'){
 if(config?.testMode&&(window as any).__sameEndMeasureHolder)window.dispatchEvent(new CustomEvent('same-end-holder-observed',{detail:{peer,via,at:performance.now(),hash:card.manifest.sha256,infoHash:card.manifest.infoHash,clipId:card.clipId}}));
}
function queueManifestScan(){
 if(!manifestDiscovery||manifestScanQueued)return;
 manifestScanQueued=true;queueMicrotask(()=>{manifestScanQueued=false;manifestDiscovery?.run()});
}
let role:'host'|'viewer'|null=null,roomId='',selfId='',token='',sourceKey='',lastInvitation='';
// New room replaces this owner; engine renewal only resets its measurement generation.
let roomDelivery=new RoomDeliveryPolicy();
const representationWindow=createClipRepresentationWindow();
let joinedRoom:{roomId:string;sourceKey:string}|undefined;
let durableOpening:Promise<void>|undefined,finishDurableOpening:(()=>void)|undefined;
let durableOpeningOwner:ReturnType<typeof createDurableViewing>|undefined;
function releaseDurableOpening(owner=durableViewing){if(owner!==durableOpeningOwner)return;finishDurableOpening?.();finishDurableOpening=undefined;durableOpening=undefined;durableOpeningOwner=undefined}
function startDurableOpening(){if(durableViewing&&!durableOpening){durableOpeningOwner=durableViewing;durableOpening=new Promise<void>(resolve=>{finishDurableOpening=resolve})}}
let durableViewing:ReturnType<typeof createDurableViewing>|undefined;let durableUntil=0,viewingRoomUntil=0,durableAnchorTouched=false,viewingStorageFailure='';
let pendingDurableAnchor:ViewingAnchor|null=null;
let readingRestoreTimer:ReturnType<typeof setTimeout>|undefined;
let cancelPendingFrameRead:(()=>void)|undefined;
function finishReadingRestore(){
 if(readingRestoreTimer!==undefined)clearTimeout(readingRestoreTimer);
 readingRestoreTimer=undefined;pendingDurableAnchor=null;
 const cancel=cancelPendingFrameRead;cancelPendingFrameRead=undefined;cancel?.();
}
function viewingPosition(kind:'video'|'audio',post:string,asset:string,duration:number,expires:number,time?:number|null){
 const d=durableViewing;if(!d)return;
 if(time===undefined)return d.snapshot().positions.find(p=>p.kind===kind&&p.post===post&&p.asset===asset&&p.expires===expires&&Math.abs(p.duration-duration)<=.25)?.seconds
 if(time===null){
  if(kind==='video')d.finishVideo(post,asset,expires);
  else d.removePosition(kind,post,asset);
  return;
 }
 if(!Number.isFinite(duration)||duration<=0||duration>181)return;
 if(Number.isFinite(time)&&time>=0&&time<duration)d.setPosition({kind,post,asset,duration,seconds:time,expires});
 else d.removePosition(kind,post,asset);
}

const socialPlaybackAuthority=createSocialPlaybackAuthority({onExpire:()=>{const page=currentPageConnection();if(joinedRoom&&joinedRoom.roomId===roomId&&joinedRoom.sourceKey===sourceKey){activeEngine()?.close();if(role==='host'&&!page)void forgetOwnerRoom(roomId);}clearRetainedClipCue();programme.pause();viewer.stop();audioPlayer.stop();programme.reset();streamStatus('Room access has expired.');
 const expired=joinedRoom, generation=session;
 if(expired)queueMicrotask(()=>{if(expired!==joinedRoom||session!==generation||leaving)return;
  cancelPendingRoomEntry(); cancelRecovery();
  if(page && page.roomId===expired.roomId){
   startLastingPageRenewal(page);
   return;
  }
  history.replaceState(null,'',location.pathname);
  // This grant has expired. Stop serving immediately, then restore the directory after teardown.
  void leave(false,true).catch(failure).finally(()=>{if(!joinedRoom||joinedRoom===expired)showEndedRoomHome()});
 });
}});
function localSocialPlaybackCurrent(){return !!joinedRoom&&socialPlaybackAuthority.valid(joinedRoom.roomId,joinedRoom.sourceKey)}
function requireSocialPlaybackAuthority(){if((joinedRoom||roomProfile===CHAT_ROOM_PROFILE)&&!localSocialPlaybackCurrent())throw Error('Room access has expired.')}

let ws:WebSocket|undefined,engine:PeerEngine|undefined,publisher:Publisher|undefined,playout:Playout|undefined;
let independentEngine:ReturnType<typeof createPeerEngineV2>|undefined;
let independentSource:ReturnType<typeof createIndependentSource>|undefined;
let independentViewer:ReturnType<typeof createIndependentViewer>|undefined;
type RoomProfile=typeof INDEPENDENT_AUDIO_PROFILE|typeof CHAT_ROOM_PROFILE;
let roomProfile:RoomProfile|undefined,roomIceServers:RTCIceServer[]=[];
const activeEngine=()=>independentEngine||engine;
const activeStats=():Record<string,number|string|boolean>|undefined=>independentViewer?.stats()||playout?.stats();
const processActiveMedia=async()=>{if(independentViewer)independentViewer.pump();else await processMedia();};
const pictureWatchdog=createPreviewPictureWatchdog();
let pictureEpisodes=0,pictureTimer=false,pictureJoining=false,pictureLimitNotified=false;
let viewerSessionKey='',recoveryEpoch=0,recoveryTimer:ReturnType<typeof setTimeout>|undefined,stabilityTimer:ReturnType<typeof setTimeout>|undefined,recoveryAttempts=0,recoveryRunning=false,recoveryIntent=true,recoveryForwarding=true,recoveryAgain=false;
let session=0,captureRequest=0,controller=new AbortController(),leaving=false,sourcePrivate:CryptoKey|undefined;
let transferDashboard:ReturnType<typeof createTransferDashboard>|undefined;
let captureLifetime:CaptureLifetime|undefined,captureCleanup:(()=>void)|undefined;
let sourceEpoch='',headSequence=0,sourceObjects:ObjectDescriptor[]=[],latestHead:LiveHead|undefined,acceptedSequence=-1,acceptedEpoch='';
class MembershipOverflowError extends Error {}
class TicketUpgradeError extends Error {}
let membershipFloor=0,membershipRevisions=new Map<string,number>();
let laneStates=new Map<string,Partial<Record<'audio'|'muxed',string>>>();
let chatReady=new Set<string>();

const clipOwners=createClipOwnerBinding(()=>clips.list());
const clipOwner=(id:string)=>clipOwners.resolve(id);
const clipAssetOwner=(id:string)=>clipOwners.resolveAsset(id,id=>clips.parentForAsset(id));
const allClips=()=>clipOwners.cards();

const hasPlayableClip=(id:string)=>!!clipOwner(id)&&clips.hasPlayable(id);
const availablePlayableClip=(id:string)=>clipOwner(id)?clips.availablePlayable(id):0;
function momentPictureState(id:string){
 const card=allClips().find(c=>c.clipId===id);if(!card)return {local:false,reported:false};
 const ids=allImages().filter(c=>c.clipId===id&&c.manifestSha256===card.manifest.sha256).map(stillId);
 const local=ids.find(imageHas),reported=ids.find(id=>imageAvailable(id)>0);
 const requestId=local??reported;
 return {local:!!local,reported:!!reported,requestId,loading:!!requestId&&pictures.busyFor(requestId)};
}
function clipPoster(id:string){
 const card=allClips().find(c=>c.clipId===id);if(!card)return;
 for(const still of allImages().filter(c=>c.clipId===id&&c.manifestSha256===card.manifest.sha256).sort((a,b)=>b.issuedAtMs-a.issuedAtMs)){const picture=pictures.get(stillId(still));if(picture?.url)return {url:picture.url,width:picture.width||still.width,height:picture.height||still.height,id:stillId(still)}}
}
const exportPermissions=createExportPermissionRoom();
type SharePost=ClipCard|ProgrammeStillCard;
type ShareMedia=ExportRepresentation|ProgrammePhotoRepresentation;
let selectedMediaShare:ReturnType<typeof createSelectedMediaShare<SharePost,ShareMedia>>|undefined;
const timeline=createRoomTimeline(id=>savedFeedOrder.startsSavedPassage(id));
const historicalPassages=createHistoricalPassages();
const savedFeedOrder=createSavedFeedOrder(renderTimeline,()=>storageController.external('Could not save or read the order of posts on this device.',true));
const directorScroll=createDirectorScroll($('room-timeline'));
keepReplayInView(video=>directorScroll.move(video,'center'));
// The feed is a book of pages (ADR-109, ADR-110). What a page holds is set in feed-pages.json; the template is fixed for the visit.
const feedGrid=createGridView({list:$('room-timeline'),move:target=>directorScroll.move(target,'start'),template:(()=>{
 const n=navigator as Navigator&{deviceMemory?:number;connection?:{downlink?:number;effectiveType?:string;saveData?:boolean}};
 return chooseTemplate({memoryGb:n.deviceMemory,cores:n.hardwareConcurrency,downlinkMbps:n.connection?.downlink,effectiveType:n.connection?.effectiveType,saveData:n.connection?.saveData});
})()});
let sharedPostInteractionVersion=0;
let archiveSharedTarget:{reference?:string;canScroll:()=>boolean}={canScroll:()=>false};
for(const type of ['pointerdown','keydown','wheel','touchstart'])document.addEventListener(type,event=>{if(event.isTrusted)sharedPostInteractionVersion++},{capture:true,passive:true});
const canCorrectCommentary=(entry:CommentaryEntry)=>role==='host'&&entry.sourceKey===sourceKey;
const timelineView=createTimelineView($<HTMLOListElement>('room-timeline'),$('timeline-announcement'),feedGrid.focusTarget,
 id=>{
  const parentId=stillParentId(id), owner=clipOwner(parentId);
  const saved=id===parentId?keptPage?.videoState?.('clip:'+id):undefined;
  return {card:owner?.card,
   receivedAtMs:owner?clips.firstReceivedAt(parentId):undefined,
   momentPicture:momentPictureState(id),poster:clipPoster(id),replayAllowed:matchCurrent()&&!replayPending,
   available:availablePlayableClip(id)||Number(!!saved?.available),local:hasPlayableClip(id)||!!saved?.local,manualGet:viewer.manualGetState(id),manualProgress:viewer.manualGetProgress(id),manualFailed:viewer.manualGetFailed(id),
   progressiveReady:viewer.progressiveReady(id),busy:clips.busy||viewer.busy,
   description:captionFor(owner?.card),
   picture:allImages().some(c=>stillId(c)===id)?{...pictures.get(id),available:imageHas(id)||imageAvailable(id)>0,busy:pictures.busy}:undefined};
 },
 (id,action,presentation)=>requestTimelineClip(id,action,presentation),
 (id,text)=>{const generation=session,old=programmePositions.get('transcript',id);void transcripts.correct(id,text).then(entry=>{if(entry&&old&&generation===session)void programmePositions.publish('transcript',id,{recordingId:old.recordingId,startMs:old.startMs,endMs:old.endMs,precision:old.precision,uncertaintyMs:old.uncertaintyMs},undefined,()=>generation===session).catch(()=>{})}).catch(()=>{if(generation===session)transcriptStatus('Correction could not be shared. Use 1–500 characters.')})},
 entry=>entry?canCorrectCommentary(entry):role==='host',
 (id,kind,text)=>{
  const entry=commentary.list().find(post=>post.id===id);
  if(!entry||!canCorrectCommentary(entry))return;
  try{
   void (kind==='edit'?commentary.edit(id,text||''):commentary.remove(id)).catch(()=>commentaryStatus('Error'));
  }catch{commentaryStatus('Error')}
 },entry=>commentary.proofState(entry),(id,kind,text)=>{const entry=matchRoom.list().find(e=>e.id===id);if(entry?.editorial)void shareMatch(()=>matchRoom.publishEditorial({id,title:entry.editorial!.title,text:text||'',remove:kind==='remove'},matchCurrent))},id=>void pictures.open(id),id=>void shareReplay(id),{audioState:id=>({parent:allClips().find(c=>c.clipId===id),description:captionFor(allClips().find(c=>c.clipId===id)),available:audioAvailable(id),local:audioHas(id),busy:(audioPlayer.busy&&audioPlayer.selection?.clipId===id)||socialAudioPreparation.isPreparing(id),selected:audioPlayer.selection?.clipId===id}),playAudio:playTimelineAudio},directorScroll);
timelineView.setPlaceRows(feedGrid);
timelineView.setSharedPostFallback($('shared-post-fallback'),tryDurableAnchor);
const catchUp=createCatchUpView({
  opener:$<HTMLButtonElement>('room-catch-up'),dialog:$<HTMLDialogElement>('catch-up-dialog'),
  read:()=>buildReceivedRecap(localSocialPlaybackCurrent()?timelineView.recapPosts():[],{
    description:id=>captionFor(allClips().find(card=>card.clipId===id)),
    readableOnly:true,
    commentaryState:entry=>commentary.proofState(entry),
    fragmentPosition:(kind,id)=>programmePositions.get(kind,id),
    discoveryOrder:(kind,id)=>timeline.discoveryOrder(kind,id),
  }),
  target:entry=>{
    const target=timelineView.recapTarget(entry.key)??(entry.correction?timelineView.correctionTarget(entry.sourceKey,entry.sourceId):undefined);
    if(target)feedGrid.revealElement(target);
    for(let parent=target?.parentElement;parent;parent=parent.parentElement)if(parent instanceof HTMLDetailsElement)parent.open=true;
    if(target?.dataset.heldCopy==='true'){const details=target.querySelector('details');if(details)details.open=true}
    return target;
  },
  sourceLabel:()=> 'Room sharer',
});
const clipVideo=$<HTMLVideoElement>('clip-player');
let reportTimer:ReturnType<typeof setTimeout>|undefined;
const videoReport=createVideoPlaybackReport({video:clipVideo,device:videoDevice(navigator.userAgent,navigator.maxTouchPoints),selected:id=>viewer.ownership?.phase==='playing'&&viewer.playbackSelection?.clipId===id,changed:()=>{
 if(reportTimer!==undefined)return;
 reportTimer=setTimeout(()=>{reportTimer=undefined;for(const peer of chatReady)sendPlaybackReport(peer);},500);
}});
function sendPlaybackReport(peer:string){
 if(roomProfile!==CHAT_ROOM_PROFILE||!peers.has(peer))return;
 const message=videoReport.wire();
 if(message)activeEngine()?.sendChat(peer,message);
}

clipVideo.muted=true;clipVideo.controls=false;
let streamSoundEnabled=true, synchronisingSound=false, explicitProgrammePause=false;
let pictureBreakSoundOverride:boolean|undefined;
// During a picture break the signed audio lane follows the listener's choice.
let pictureBreakListening=false;
let pictureBreakAudioViewer:ReturnType<typeof createLiveAudioViewer>|undefined;
let pictureBreakAudioRetryAt=0;
const pictureBreakElement=$<HTMLAudioElement>('room-live-break-audio');
const programmeSoundEnabled=()=>pictureBreakSoundOverride??streamSoundEnabled;
const hostSoundIntent=createHostSoundIntent();
let videoControls:ReturnType<typeof createProgrammeMediaControls>|undefined,audioControls:ReturnType<typeof createProgrammeMediaControls>|undefined;
let videoControlIdentity:ClipIdentity|undefined,audioControlIdentity:ClipIdentity|undefined;
let liveAudioRoom:ReturnType<typeof createLiveAudioRoom>|undefined, liveAudioViewer:ReturnType<typeof createLiveAudioViewer>|undefined;
const audioGraphOwner=createAppProgrammeAudioOwner(),audioSlot=createLiveAudioRenditionSlot();
let retainedAudio:RetainedRoomAudio|undefined, retainedHead:any;
let adaptiveRetainedAudio:ReturnType<typeof createAdaptiveRetainedAudio>|undefined;
let retainedSourceSeen=false;
let retainedOwner:{roomId:string;sourceKey:string;active:boolean}|undefined;
let modernAudio:ReturnType<typeof audioGraphOwner.open>,audioPolicy:LiveAudioRenditionPolicy|undefined,audioControlCost=new LiveAudioControlCost();
let lastActiveAudioProfile:'aac96'|'aac48mono'|undefined;
const activeAudio=()=>adaptiveRetainedAudio?.element()??modernAudio?.controller.element()??liveAudio;
// Retained playback reports only evidence held by its own receiver and native player.
const retainedClockHealth=createRetainedClockHealth();
const retainedViewer={
 status:()=>{const b=retainedAudio?.status(),l=b?.receiver.ledger,p=b?.playback,n=p?.native,edge=adaptiveRetainedAudio?.programmeReceivedEdge()??l?.receivedEdge??null,cursor=l?.cursor??null;
  const selectedProfile=b?.identity?.profile;
  const roomHead=selectedProfile==='aac96'||selectedProfile==='aac48mono'?liveAudioRoom?.currentRenditionHead(selectedProfile):undefined;
  const selectedHead=retainedHeadForIdentity(b?.identity,[roomHead,retainedHead]);
  const backlog=edge!==null&&cursor!==null?Math.max(0,edge-cursor):0;
  const {bufferSeconds:ahead,ready,stalled:nativeStalled}=retainedNativeHealth({begun:!!b?.begun,positioned:!!p?.positioned,phase:p?.phase??'waiting',native:n??null,paused:activeAudio().paused,seeking:activeAudio().seeking});
  const stalled=nativeStalled||retainedClockHealth.stalled(n?.currentTime,p?.phase==='playing'&&programme.canConsumeLive);
  return {recordingId:l?.recordingId??null,receivedEdgeMs:edge===null?null:edge*1000,sourceState:selectedHead?.state??'unknown',state:b?.failed?'error':p?.phase??'waiting',native:n??null,bufferSeconds:ahead,encodedBacklogSeconds:backlog,startReady:ready&&!b?.restoreReservePending,returnReady:ready&&!b?.restoreReservePending,stalled,positionExpired:false,joiningLatest:false,detail:b?.failed||p?.detail||b?.receiver.detail||'',failureClass:b?.failed?'retained-error':undefined,retryAttempts:b?.receiver.failures??0,retryExhausted:false};},
 pause:(_options?:unknown)=>retainedAudio?.pause(),play:()=>retainedAudio?.play()??Promise.reject(Error('Waiting for retained sound')),tick:()=>retainedAudio?.tick(),rejoin:()=>false,
};
const activeViewer=()=>retainedAudio?retainedViewer:modernAudio?.controller??liveAudioViewer;

type RetainedSourceOffer = {head: any; profile: 'legacy' | 'aac96' | 'aac48mono'};
let retainedSourceChoice: ReturnType<typeof createRetainedSourceChoice<RetainedSourceOffer>> | undefined;
let sourceChoiceBridge: RetainedRoomAudio | undefined;
let sourceChoiceReason: 'source-change' | 'recovery' = 'source-change';
function offerRetainedSource(id: string, room: ReturnType<typeof createLiveAudioRoom>, generation: number, socket: WebSocket, reason: 'source-change' | 'recovery') {
 const old = retainedAudio, owner = retainedOwner;
 if (!old || !owner || generation !== session || ws !== socket || liveAudioRoom !== room) return;
 if(reason==='recovery'){
  // A current source-change offer takes precedence over retrying old sound.
  if(retainedSourceChoice?.state().offered&&sourceChoiceReason==='source-change')return;
  const fresh=[room.currentRenditionHead('aac48mono'),room.currentRenditionHead('aac96')].some(head=>head?.recordingId===id&&head.state==='running'&&head.expiresAtMs>Date.now())||(()=>{const head=room.currentHead();return head?.epochId===id&&head.state==='running'&&head.expiresAtMs>Date.now()})();
  if(!fresh)return;
 }
 if (!retainedSourceChoice || sourceChoiceBridge !== old) {
  retainedSourceChoice?.close();
  sourceChoiceBridge = old;
  let resumeAfterSwitch = false;
  const choice: NonNullable<typeof retainedSourceChoice> = createRetainedSourceChoice<RetainedSourceOffer>({
   current: (): boolean => retainedSourceChoice === choice && generation === session && ws === socket && liveAudioRoom === room && (role === 'viewer'||role === 'host'),
   resolve: expected => {
    if(role==='host'){const head=room.currentHead();return head?.epochId===expected&&head.expiresAtMs>Date.now()&&head.state==='running'?{head,profile:'legacy'}:undefined}
    const profiles = audioPolicy?.settings.initialProfile === 'aac96' ? ['aac96', 'aac48mono'] as const : ['aac48mono', 'aac96'] as const;
    for (const profile of profiles) {
     const head = room.currentRenditionHead(profile);
     if (head?.recordingId === expected && head.expiresAtMs > Date.now() && head.state === 'running') return {head, profile};
    }
    const head = room.currentHead();
    return head?.epochId === expected && head.expiresAtMs > Date.now() && head.state === 'running' ? {head, profile: 'legacy'} : undefined;
   },
   stopPlayback: () => {
    if (retainedAudio !== old || retainedOwner !== owner) throw Error('Source choice owner changed');
    resumeAfterSwitch = programme.state.intent !== 'paused' && !explicitProgrammePause;
    programme.pause();
    audioPlayer.stop(); viewer.stop(); programme.reset();
   },
   retire: async () => {
    await old.close();
    return old.whenSettled();
   },
   activate: fresh => {
    if (retainedAudio !== old || retainedOwner !== owner) throw Error('Source choice owner changed');
    owner.active = false;
    retainedOwner = undefined; retainedAudio = undefined; adaptiveRetainedAudio = undefined; retainedHead = undefined;
    programme.reset();
    acceptRetainedHead(fresh.head, fresh.profile, room, generation, socket, true);
    if (!retainedAudio) throw Error('Shared source is not ready');
    if (resumeAfterSwitch && !explicitProgrammePause) programme.backToLive();
    if ($<HTMLInputElement>('stream-video-auto').checked && !explicitProgrammePause) startStreamWatching();
   },
   changed: () => renderProgramme(),
  });
  retainedSourceChoice = choice;
 }
 sourceChoiceReason = reason;
 retainedSourceChoice?.offer(id);
}
function renderRetainedSourceChoice() {
 const choice = retainedSourceChoice, state = choice?.state();
 if (choice && !state?.busy && sourceChoiceReason === 'recovery' && !retainedAudio?.status().failed) {
  choice.close(); retainedSourceChoice = undefined; sourceChoiceBridge = undefined;
 }
 const current = retainedSourceChoice?.state();
 const panel = $('programme-source-choice'), button = $<HTMLButtonElement>('programme-source-switch');
 const offered=!!role&&(!!current?.offered||!!(archiveMissing&&!retainedAudio&&archiveHeads.size));
 panel.classList.toggle('hidden', !offered);
 const attention=$<HTMLButtonElement>('stream-sound-choice-jump');
 attention.classList.toggle('hidden', !offered);
 attention.disabled=!!current?.busy;
 attention.textContent=sourceChoiceReason==='recovery'||archiveMissing?'Sound needs attention — Show choices':'Shared sound changed — Show choices';
 button.disabled = !!current?.busy;
 button.textContent = current?.busy ? 'Switching sound…' : 'Follow current shared sound';
 $('programme-source-choice-note').textContent = archiveMissing&&!retainedAudio ? archiveWaitReason==='unavailable'?'Saved audio could not be checked. Retry temporary storage, or choose current shared sound.':archiveRepairState==='timed-out'?'Saved audio is still missing. Retry temporary storage, or choose current shared sound.':'The latest saved listening position is missing audio. Checking peers; you can choose current shared sound.' : current?.busy ? 'Closing the previous sound before switching…' :
  current?.error === 'cleanup-unverified' ? 'The previous player did not close cleanly. Reload this page before reconnecting.' :
  current?.error ? 'The shared sound is not ready to switch. Wait a moment, then try again.' :
  sourceChoiceReason === 'recovery' ? 'Shared sound could not restart safely. You can wait for recovery or choose the current shared sound.' :
  'The sharer has changed the shared sound. You can keep listening to saved commentary, or choose when to switch.';
 renderUsableProgrammeOrientation();
}
function cleanUpExpiredClips() {
 // Storage can be unavailable or blocked by another tab. A later wake or save retries.
 void collectExpiredClips().catch(() => {});
 void collectExpiredProgrammeStills().catch(() => {});
 void collectExpiredRoomFeedState().catch(() => {});
}
cleanUpExpiredClips();
const storagePreference=createClipStoragePreference();
let archiveSession:ReturnType<typeof createAudioArchiveSession>|undefined;
let archiveController:ReturnType<typeof createRoomAudioArchive>|undefined;
let archiveTransport:ReturnType<typeof createAudioArchiveTransport>|undefined;
let archiveScope:{roomId:string;sourceKey:string;expiresAtMs:number;current:()=>boolean}|undefined;
let archiveStatus:RoomArchiveStatus|undefined;
let archiveStart:(()=>void)|undefined;
let archiveStore:ReturnType<typeof openAudioArchiveStore>|undefined;
let archiveBoot=false, archiveMissing=false;
let archiveLocalReplayRecording:string|undefined;
let archiveWaitReason:'missing'|'unavailable'='missing',archiveRepairState:'idle'|'trying'|'timed-out'='idle';
let archiveRepairCursor:ArchiveCursor|undefined,archiveRepairToken:object|undefined;
let archiveRetryRepair:(()=>void)|undefined;
const archiveHeads=new Map<'legacy'|'aac96'|'aac48mono',any>();
const archiveChat=new Map<string,NonNullable<ReturnType<ReturnType<typeof createAudioArchiveSession>['bindChat']>>>();
const archiveCaps=new Map<string,string>();
const archiveProofHints=new Map<string,object>();
let archiveProofDemand:ReturnType<typeof createArchiveProofDemand>|undefined;
let archiveProofInterests:ArchiveGroup[]=[];
function noteArchiveProofInterest(group:ArchiveGroup){if(archiveProofInterests.length&&archiveProofInterests[0].recordingId!==group.recordingId)archiveProofInterests=[];if(archiveProofInterests.some(existing=>existing.recordingId===group.recordingId&&existing.epochId===group.epochId&&existing.profile===group.profile))return;if(archiveProofInterests.length>=2)archiveProofInterests.shift();archiveProofInterests.push({...group});archiveTransport?.setProofInterest(group)}
let archiveGapDemandCapture:ReturnType<typeof createArchiveFirstGapObserver<ReturnType<ReturnType<typeof createArchiveProofDemand>['snapshot']>>>|undefined;
function archiveNetworkClose(){archiveProofDemand?.close();archiveProofDemand=undefined;archiveTransport?.close();archiveTransport=undefined;archiveSession?.invalidate();archiveSession=undefined;archiveChat.clear();archiveCaps.clear();archiveProofHints.clear();archiveRepairToken=undefined;archiveRetryRepair=undefined}
function archiveChatState(id:string,ready:boolean){
 if(!ready){archiveChat.get(id)?.ready(false);archiveChat.delete(id);archiveCaps.delete(id);archiveProofHints.delete(id);archiveTransport?.forgetPeer(id);return}
 const binding=archiveSession?.bindChat(id);if(!binding||!binding.ready(true))return;archiveChat.set(id,binding);archiveTransport?.announce(id);if(archiveRepairState==='timed-out')archiveRetryRepair?.();
}
function archiveReceive(id:string,raw:string){
 return dispatchArchiveChat(raw,{account:bytes=>audioControlCost.record(bytes,performance.now()),hasTransport:()=>!!archiveTransport,receive:value=>{archiveTransport?.receiveChat(id,value)},bufferCapability:value=>{if(archiveChat.get(id)?.current())archiveCaps.set(id,value)}});
}
function acceptArchiveProof(controller:NonNullable<typeof archiveController>,proof:ArchiveRecord){const accepted=controller.acceptProof(proof)==='accepted';if(accepted&&archiveController===controller)archiveProofDemand?.satisfy(proof);return accepted}
function archiveProofHint(transport:NonNullable<typeof archiveTransport>,controller:NonNullable<typeof archiveController>,peer:string,digest:string){
 const token={};archiveProofHints.set(peer,token);let attempts=0;
 const pull=()=>{
  if(archiveProofHints.get(peer)!==token||archiveTransport!==transport||archiveController!==controller||++attempts>8)return;
  void transport.getProof(peer,digest).then(proof=>{if(archiveProofHints.get(peer)===token&&archiveTransport===transport){acceptArchiveProof(controller,proof);archiveProofHints.delete(peer)}}).catch(()=>{if(archiveProofHints.get(peer)===token&&archiveTransport===transport)setTimeout(pull,300)});
 };
 pull();
}
async function archiveRestoreSnapshot(){
 const controller=archiveController,scope=archiveScope;
 const current=()=>!!controller&&!!scope&&archiveController===controller&&archiveScope===scope&&scope.current();
 if(!controller||!scope||!current())return {status:'unavailable'};
 try{
  const result=await controller.restoreSaved();if(!current())return {status:'closed'};
  if(result.status!=='ready')return {status:result.status};
  const {cursor,objects}=result.window,media=objects.filter(object=>object.descriptor.kind==='media');
  const sequences=media.map(object=>object.descriptor.sequence);
  return {status:'ready',ended:result.window.ended,profile:cursor.group.profile,sourceSeconds:cursor.sourceSeconds,mediaObjects:media.length,objects:objects.length,totalBytes:objects.reduce((sum,object)=>sum+object.bytes.byteLength,0),firstSequence:sequences.length?Math.min(...sequences):null,lastSequence:sequences.length?Math.max(...sequences):null};
 }catch{return {status:current()?'unavailable':'closed'}}
}
async function archiveRangeSnapshot(fromSeconds:number,toSeconds:number){
 const controller=archiveController,scope=archiveScope,store=archiveStore,owner=retainedAudio,recordingId=owner?.status().identity?.recordingId;
 let active=true;const current=()=>active&&!!controller&&!!scope&&!!store&&!!owner&&archiveController===controller&&archiveScope===scope&&archiveStore===store&&retainedAudio===owner&&owner.status().identity?.recordingId===recordingId&&scope.current();
 let stage='binding';const empty=(status:string,code=status)=>({status,stage,code,fromSeconds,toSeconds,contiguousThrough:fromSeconds,covered:false,verifiedMedia:0,verifiedBytes:0,profiles:[]});
 if(!store||!scope||!recordingId||!current())return empty('unavailable','missing');
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([(async()=>{stage='open-store';const opened=await store;if(!current())return empty('unavailable','stale');stage='qualification';return archiveRangeQualification(opened,{roomId:scope.roomId,sourceKey:scope.sourceKey},recordingId,fromSeconds,toSeconds,current)})(),new Promise<ReturnType<typeof empty>>(resolve=>{timer=setTimeout(()=>resolve(empty('timeout')),15000)})])}catch{return empty('unavailable','exception')}finally{active=false;if(timer!==undefined)clearTimeout(timer)}
}
async function archiveTerminalSnapshot(){
 const controller=archiveController,scope=archiveScope,store=archiveStore,owner=retainedAudio,identity=owner?.status().identity;
 const group=identity?{recordingId:identity.recordingId,epochId:identity.epochId,profile:identity.profile}:undefined;
 let active=true;const current=()=>{try{const now=owner?.status().identity;return active&&!!controller&&!!scope&&!!store&&!!owner&&!!group&&archiveController===controller&&archiveScope===scope&&archiveStore===store&&retainedAudio===owner&&scope.current()&&now?.recordingId===group.recordingId&&now?.epochId===group.epochId&&now?.profile===group.profile}catch{return false}};
 const empty=(status:string)=>({status,profile:group?.profile??null,finalSequence:null,sourceEndSeconds:null,verifiedFinalBytes:0});
 if(!store||!scope||!group||!current())return empty('unavailable');let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([(async()=>{const opened=await store;if(!current())return empty('closed');const generation=controller!.qualificationGeneration();if(generation===null)return empty('unavailable');return archiveTerminalQualification(opened,{roomId:scope.roomId,sourceKey:scope.sourceKey},scope.expiresAtMs,group,generation,current)})(),new Promise<ReturnType<typeof empty>>(resolve=>{timer=setTimeout(()=>resolve(empty('timeout')),15000)})])}catch{return empty('unavailable')}finally{active=false;if(timer!==undefined)clearTimeout(timer)}
}
function archiveStorageText(){
 if(!storagePreference.desired)return ' Programme audio uses memory only.';
 if(!archiveStatus||archiveStatus.readiness==='starting')return ' Checking programme audio storage…';
 if(archiveStatus.readiness!=='ready')return ' Programme audio storage is unavailable. Retry or choose current sound.';
 let text=' Programme audio storage is ready.';
 if(archiveStatus.gap)text+=' Some audio could not be saved.';
 if(archiveMissing)text+=archiveWaitReason==='unavailable'?' Saved audio could not be checked. Retry or choose current sound.':archiveRepairState==='timed-out'?' Saved audio is still missing. Retry, or choose current sound.':' The latest saved listening position is missing audio; checking available peers.';
 else if(archiveStatus.position==='saved')text+=' Your listening position is saved.';
 else if(archiveStatus.position==='pending')text+=' Saving your listening position…';
 else if(archiveStatus.position==='unavailable')text+=' Your listening position could not be saved.';
 return text;
}
function archiveRender(){if(typeof storageController!=='undefined')storageController.external(storageClipMessage)}
async function importSavedArchive(window:Extract<Awaited<ReturnType<NonNullable<typeof archiveController>['restoreSaved']>>,{status:'ready'}>['window'],room:NonNullable<typeof liveAudioRoom>,scope:NonNullable<typeof archiveScope>,generation:number,socket:WebSocket,current:()=>boolean){
 type Owned={owner:NonNullable<typeof retainedOwner>;bridge:NonNullable<typeof retainedAudio>};
 return guardedArchiveImport<Owned>({current,eligible:()=>!retainedAudio&&liveAudioRoom===room,create:()=>{createRetainedBridge(window.cursor.group.profile,room,generation,socket);if(!retainedOwner||!retainedAudio)throw Error('Saved audio player unavailable');return {owner:retainedOwner,bridge:retainedAudio}},owns:value=>retainedOwner===value.owner&&retainedAudio===value.bridge&&value.owner.active,
  load:async value=>{await value.bridge.importArchiveWindow({records:window.records,objects:window.objects,cursor:window.cursor.sourceSeconds,localOwnerCurrent:()=>current()&&retainedOwner===value.owner&&retainedAudio===value.bridge&&value.owner.active&&scope.current()})},
  commit:()=>{retainedSourceSeen=true;archiveLocalReplayRecording=window.cursor.group.recordingId},dispose:async value=>{if(retainedOwner===value.owner&&retainedAudio===value.bridge){value.owner.active=false;retainedOwner=undefined;retainedAudio=undefined;adaptiveRetainedAudio=undefined;await value.bridge.close()}}});
}
function attemptArchiveRepair(cursor:ArchiveCursor,controller:NonNullable<typeof archiveController>,network:NonNullable<typeof archiveSession>,generation:number,socket:WebSocket){
 if(archiveRepairToken||!archiveMissing||retainedAudio)return;
 const token=archiveRepairToken={},deadline=performance.now()+30000,scope=archiveScope,initialRoom=liveAudioRoom,transport=archiveTransport;
 if(!scope||!initialRoom||!transport){archiveRepairToken=undefined;archiveRepairState='timed-out';archiveRender();return}
 archiveRepairState='trying';archiveRender();
 const bindingCurrent=()=>archiveRepairToken===token&&archiveMissing&&archiveController===controller&&archiveSession===network&&archiveScope===scope&&archiveTransport===transport&&liveAudioRoom===initialRoom&&generation===session&&ws===socket&&network.currentForNetwork()&&scope.current();
 const roomCurrent=()=>bindingCurrent()&&performance.now()<deadline;
 const eligible=()=>!retainedAudio;
 void runBoundedArchiveRepair({current:bindingCurrent,eligible,now:()=>performance.now(),deadline,peers:()=>[...archiveChat.keys()],wait:()=>new Promise(resolve=>setTimeout(resolve,1000)),attempt:async id=>{
  if(!await repairArchiveCursor(transport,id,cursor,()=>roomCurrent()&&eligible(),deadline,record=>acceptArchiveProof(controller,record)))return false;
  if(!roomCurrent()||!eligible())return false;
  const restored=await controller.restoreSaved();
  if(!roomCurrent()||!eligible()||restored.status!=='ready'||restored.window.cursor.commitOrder!==cursor.commitOrder)return false;
  const result=await importSavedArchive(restored.window,initialRoom,scope,generation,socket,roomCurrent);
  return result==='restored'&&roomCurrent();
 }}).then(result=>{
  if(archiveRepairToken!==token)return;
  if(result==='repaired'&&bindingCurrent()){
   archiveMissing=false;archiveRepairCursor=undefined;archiveRepairState='idle';archiveRepairToken=undefined;archiveRender();
   const pending=[...archiveHeads.entries()];archiveHeads.clear();for(const [profile,head] of pending)acceptRetainedHead(head,profile,initialRoom,generation,socket);return;
  }
  archiveRepairToken=undefined;if(result==='timed-out'&&archiveMissing){archiveRepairState='timed-out';archiveRender();renderProgramme()}
 }).catch(()=>{if(archiveRepairToken===token){archiveRepairToken=undefined;if(archiveMissing){archiveRepairState='timed-out';archiveRender();renderProgramme()}}});
}

function archiveStartNetwork(welcome:any,generation:number,socket:WebSocket,newRole:'host'|'viewer',sharedSender:NonNullable<ReturnType<typeof createSharedSendArbiter>>,networkAllowed:()=>boolean){
 archiveNetworkClose();
 try { archiveSession=createAudioArchiveSession(welcome,{roomId,sourceKey,role:newRole,generation,current:()=>networkAllowed()&&generation===session&&ws===socket&&socket.readyState===WebSocket.OPEN,canForward:()=>newRole==='host'||selectedForwarding()}); }
 catch {archiveStatus={state:'storage-unavailable',readiness:'unavailable',gap:false,position:'unknown'};archiveBoot=false;if(newRole==='viewer'&&!retainedAudio&&storagePreference.desired){archiveMissing=true;archiveWaitReason='unavailable'}archiveRender();return}
 const network=archiveSession;
 if(!storagePreference.desired){archiveBoot=false;return}
 for(const id of chatReady)archiveChatState(id,true);
 const same=archiveScope&&archiveScope.roomId===roomId&&archiveScope.sourceKey===sourceKey&&archiveScope.expiresAtMs===network.expiresAtMs&&archiveScope.current();
 if(!same){
  if(archiveController)void archiveController.close();
  const lifetime=network;archiveScope={roomId,sourceKey,expiresAtMs:network.expiresAtMs,current:()=>lifetime.roomLifetimeCurrent()};
  const scope=archiveScope,storePromise=archiveStore=openAudioArchiveStore();
  archiveStatus=undefined;archiveProofInterests=[];archiveLocalReplayRecording=undefined;
  archiveGapDemandCapture=config.testMode?createArchiveFirstGapObserver(value=>({jobs:value.jobs.map(job=>({...job}))})):undefined;
  archiveController=createRoomAudioArchive({qualificationDiagnostics:config.testMode,scope:{roomId,sourceKey},expiresAtMs:network.expiresAtMs,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>archiveScope===scope&&scope.current()&&storagePreference.desired,storeFactory:()=>storePromise,onStatus:value=>{if(archiveScope===scope){archiveGapDemandCapture?.observe(value.gap,()=>archiveProofDemand?.snapshot()??null);archiveStatus=value;archiveRender()}},onProof:(record,digest)=>{void archiveTransport?.announceProof(record,digest)}});
 }
 archiveBoot=newRole==='viewer'&&!retainedAudio;
 const controller=archiveController!,scope=archiveScope!,storePromise=archiveStore!;
 archiveProofDemand=createArchiveProofDemand({current:()=>archiveSession===network&&archiveController===controller&&archiveScope===scope&&network.currentForNetwork()&&scope.current(),transport:()=>archiveTransport,peers:()=>[...archiveChat.keys()],accept:proof=>controller.acceptProof(proof)==='accepted'});
  void (async()=>{
   const ready=await controller.ready();
   if(archiveController!==controller||archiveSession!==network)return;
   if(ready==='ready'){
    const store=await storePromise;const deletionGeneration=await store.currentGeneration({roomId:scope.roomId,sourceKey:scope.sourceKey});
    if(archiveController!==controller||archiveSession!==network||!network.currentForNetwork())return;
    const transport=createAudioArchiveTransport({session:network,store,deletionGeneration,sharedSender,iceServers:welcome.iceServers,sendChat:(peer,raw,current)=>activeEngine()?.sendChat(peer,raw,current)??false,onProofHint:(peer,hint)=>archiveProofHint(transport,controller,peer,hint.proofDigest),onProofPush:(_peer,proof)=>acceptArchiveProof(controller,proof)});
    archiveTransport=transport;for(const group of archiveProofInterests)transport.setProofInterest(group);
    for(const [id,binding] of archiveChat)if(binding.current()){transport.announce(id);const cap=archiveCaps.get(id);if(cap)transport.receiveChat(id,cap)}
    archiveCaps.clear();
   }
   if(archiveBoot&&newRole==='viewer'){
    const restored=await controller.restoreSaved();
    const current=()=>archiveController===controller&&archiveSession===network&&archiveScope===scope&&network.currentForNetwork()&&generation===session&&ws===socket;
    if(!current())return;
    const disposition=archiveRestoreDisposition(restored.status);
    if(disposition==='restore'&&restored.status==='ready'&&liveAudioRoom){
     const result=await importSavedArchive(restored.window,liveAudioRoom,scope,generation,socket,current);
     if(result==='stale'||!current())return;
     archiveMissing=result!=='restored';archiveWaitReason='unavailable';
    }else if(disposition==='fresh'){archiveMissing=false;archiveRepairCursor=undefined;archiveRepairState='idle'}
    else if(restored.status==='missing'){
     archiveMissing=true;archiveWaitReason='missing';archiveRepairCursor=restored.cursor;
     archiveRetryRepair=()=>{if(archiveRepairCursor)attemptArchiveRepair(archiveRepairCursor,controller,network,generation,socket)};
     archiveRetryRepair();
    }else {archiveMissing=true;archiveWaitReason='unavailable'}
    archiveBoot=false;archiveRender();renderProgramme();
    if(!archiveMissing){const pending=[...archiveHeads.entries()];archiveHeads.clear();for(const [profile,head] of pending)if(liveAudioRoom)acceptRetainedHead(head,profile,liveAudioRoom,generation,socket)}
   }
  })().catch(()=>{if(archiveController===controller&&archiveSession===network){archiveBoot=false;archiveMissing=newRole==='viewer'&&!retainedAudio;archiveWaitReason='unavailable';archiveStatus={state:'storage-unavailable',readiness:'unavailable',gap:true,position:'unavailable'};archiveRender();renderProgramme()}});
}

let initialRetainedTimer: ReturnType<typeof setTimeout> | undefined;
function retainedTransport(room: ReturnType<typeof createLiveAudioRoom>, generation: number, socket: WebSocket) {
 return {
  current: () => generation === session && ws === socket && socket.readyState === WebSocket.OPEN && liveAudioRoom === room,
  requester: selfId,
  fetch: (profile: 'aac96' | 'aac48mono', descriptor: Parameters<typeof retainedFetch>[2], signal: AbortSignal, proof?: (current:()=>boolean)=>void) => retainedFetch(room, profile, descriptor, signal, proof),
  request: room.requestAudioHistory,
  fetchHistory: room.fetchAudioHistory,
 };
}
const loadVerifiedArchive:NonNullable<Parameters<typeof createRetainedProgrammeAudioBridge>[0]['loadVerifiedArchive']>=async(group,map,descriptor,signal)=>{
 const controller=archiveController,scope=archiveScope,store=archiveStore;
 const current=()=>!!controller&&!!scope&&!!store&&archiveLocalReplayRecording===group.recordingId&&archiveController===controller&&archiveScope===scope&&archiveStore===store&&scope.current();
 if(!store||!scope||!current())return undefined;
 try{const opened=await store;if(!current()||signal.aborted)return undefined;return await readOwnVerifiedArchiveObject(opened,{roomId:scope.roomId,sourceKey:scope.sourceKey},scope.expiresAtMs,group,map,descriptor,signal,current)}catch{return undefined}
};
function createRetainedBridge(profile: 'legacy' | 'aac96' | 'aac48mono',room: ReturnType<typeof createLiveAudioRoom>,generation:number,socket:WebSocket) {
  if (!MediaSource.isTypeSupported('audio/mp4; codecs="mp4a.40.2"')) return;
  if (initialRetainedTimer !== undefined) { clearTimeout(initialRetainedTimer); initialRetainedTimer = undefined; }
  const owner = {roomId, sourceKey, active: true};
  retainedOwner = owner;
  const notifier = createRetainedNotifier<RetainedRoomAudio>({current: () => retainedAudio, owned: () => owner.active && retainedOwner === owner, notify: () => { sharedTabSound.refresh(); syncProgrammeLive(); renderProgramme(); renderBroadcastSound(); }});
  const ownerLifetime=archiveScope?.current;
  const owned = () => owner.active && retainedOwner === owner && (!ownerLifetime || ownerLifetime());
  const expireClip = () => {
   if (!notifier.isCurrent()) return;
   const token = programme.state.selection?.token;
   if (token !== undefined) programme.expirePreservedClip(token);
  };
  if (profile !== 'legacy' && audioPolicy?.settings.enabled) {
   adaptiveRetainedAudio = createAdaptiveRetainedAudio({roomId, sourceKey, initialProfile: profile, diagnostics: config.testMode ? {elements: [{element: liveAudio, id: 'programme-live-audio'}, {element: alternateLiveAudio, id: 'programme-live-audio-alternate'}]} : undefined,
    primaryElement: liveAudio,
    alternateElement: () => activeAudio() === liveAudio ? alternateLiveAudio : liveAudio,
    makeBridge: createRetainedProgrammeAudioBridge, transport: retainedTransport(room, generation, socket),
    ownerCurrent: owned, allowLocalReplayWhileDisconnected: !!archiveScope, loadVerifiedArchive, onVerifiedObject: (event,signal,remainingMediaMs)=>{if(role==='viewer')noteArchiveProofInterest(event.group);const controller=archiveController;const result=controller?.acceptVerifiedObject(event);if(result==='queued'&&role==='viewer'){archiveProofDemand?.request(event.group,event.descriptor.sequence,event.map,event.descriptor);return controller?.waitForReceiverSettlement(event,signal,remainingMediaMs)}}, onAudiblePositionCommitted: position=>archiveController?.commitPosition(position,owned), canConsumeProgramme: () => programme.canConsumeLive,
    changed: notifier.changed, onReservationExhausted: expireClip, sourceEnvelope: PROGRAMME_AUDIO_SOURCE_ENVELOPE});
   retainedAudio = adaptiveRetainedAudio;
  } else {
   retainedAudio = createRetainedProgrammeAudioBridge({roomId, sourceKey, profile, element: liveAudio, diagnostics: config.testMode,
    ownerCurrent: owned, allowLocalReplayWhileDisconnected: !!archiveScope, loadVerifiedArchive, onVerifiedObject: (event,signal,remainingMediaMs)=>{if(role==='viewer')noteArchiveProofInterest(event.group);const controller=archiveController;const result=controller?.acceptVerifiedObject(event);if(result==='queued'&&role==='viewer'){archiveProofDemand?.request(event.group,event.descriptor.sequence,event.map,event.descriptor);return controller?.waitForReceiverSettlement(event,signal,remainingMediaMs)}}, onAudiblePositionCommitted: position=>archiveController?.commitPosition(position,owned), fetch: (descriptor, signal, proof) => retainedFetch(room, profile, descriptor, signal, proof),
    history: {requester: selfId, request: room.requestAudioHistory, fetch: room.fetchAudioHistory},
    current: () => generation === session && ws === socket && socket.readyState === WebSocket.OPEN && liveAudioRoom === room,
    canConsume: () => programme.canConsumeLive, changed: notifier.changed,
    maxBytes: 64 * 1024 * 1024, maxEntries: 4096, maxDurationSeconds: 3600,
    sourceEnvelope: PROGRAMME_AUDIO_SOURCE_ENVELOPE, allowReservations: true, onReservationExhausted: expireClip});
  }
  notifier.bind(retainedAudio);
}
function acceptRetainedHead(head: any, profile: 'legacy' | 'aac96' | 'aac48mono', room: ReturnType<typeof createLiveAudioRoom>, generation: number, socket: WebSocket, initialFallback = false) {
 if (generation !== session || ws !== socket || liveAudioRoom !== room || roomProfile===CHAT_ROOM_PROFILE) return;
 if(archiveBoot&&!retainedAudio){archiveHeads.set(profile,head);return}
 if(archiveMissing&&!retainedAudio){archiveHeads.set(profile,head);renderProgramme();return}
 if (!retainedAudio && audioPolicy?.settings.enabled && !initialFallback) {
  const preferred = room.currentRenditionHead(audioPolicy.settings.initialProfile);
  if (preferred?.state === 'running') {
   head = preferred;
   profile = preferred.profile;
  } else if (!initialFallback && profile !== audioPolicy.settings.initialProfile) {
   // Give the preferred small rendition a short opportunity to arrive. Older
   // publishers still get a bounded fallback, rather than waiting forever.
   if (initialRetainedTimer === undefined) initialRetainedTimer = setTimeout(() => {
    initialRetainedTimer = undefined;
    if (generation !== session || ws !== socket || liveAudioRoom !== room || retainedAudio) return;
    const available = room.currentRenditionHead('aac48mono')?.state === 'running' ? room.currentRenditionHead('aac48mono') : room.currentRenditionHead('aac96')?.state === 'running' ? room.currentRenditionHead('aac96') : room.currentHead();
    if (available) acceptRetainedHead(available, 'profile' in available ? available.profile : 'legacy', room, generation, socket, true);
   }, 1500);
   return;
  }
 }
 if(adaptiveRetainedAudio&&profile==='legacy'){
  const identity=retainedAudio?.status().identity;
  if(identity&&head.epochId!==identity.recordingId)offerRetainedSource(head.epochId,room,generation,socket,'source-change');
  return;
 }
 const recordingId = profile === 'legacy' ? head.epochId : head.recordingId;
 if (retainedAudio) {
  const identity = retainedAudio.status().identity;
  if (!adaptiveRetainedAudio && identity && identity.profile !== profile) {
   if(identity.profile==='legacy'&&profile!=='legacy')offerRetainedSource(recordingId,room,generation,socket,'source-change');
   return;
  }
  if (identity && (identity.recordingId !== recordingId || identity.profile === profile && identity.epochId !== head.epochId)) {
   // A separate explicit source-choice flow must resolve this change. Never
   // reinterpret an independent rendition epoch as a new programme.
   offerRetainedSource(recordingId,room,generation,socket,'source-change');
   return;
  }
 } else {
  createRetainedBridge(profile,room,generation,socket);
  if(!retainedAudio)return;
 }
 try {
  if (adaptiveRetainedAudio && profile !== 'legacy') adaptiveRetainedAudio.updateHead(profile, head);
  else (retainedAudio as ReturnType<typeof createRetainedProgrammeAudioBridge>).updateHead(head);
  const activeProfile = retainedAudio.status().identity?.profile;
  retainedHead = activeProfile === 'aac96' || activeProfile === 'aac48mono' ? room.currentRenditionHead(activeProfile) : head;
  retainedSourceSeen = true;
 } catch { /* Invalid or unavailable heads never advance the retained source. */ }
}
/** Only the current room may bind an accepted head to a retained player. */
function acceptRoomLegacyHead(newRole:'host'|'viewer',head:Parameters<typeof acceptRetainedHead>[0],room:ReturnType<typeof createLiveAudioRoom>,generation:number,socket:WebSocket){
 if(generation!==session||liveAudioRoom!==room||ws!==socket)return;
 if(newRole==='viewer'){
  if(!pictureBreakListening||roomProfile!==CHAT_ROOM_PROFILE||!MediaSource.isTypeSupported('audio/mp4; codecs="mp4a.40.2"'))return;
  if(!pictureBreakAudioViewer){
   const listener=createLiveAudioViewer({element:pictureBreakElement,fetch:(descriptor,signal)=>room.fetch(descriptor,signal),onChange:()=>queueMicrotask(()=>{
    if(pictureBreakAudioViewer===listener)syncPictureBreakPlayback();
   })});
   // The picture fallback follows live sound even before its first Play.
   listener.pause({keepLatest:true});
   pictureBreakAudioRetryAt=0;
   pictureBreakAudioViewer=listener;
  }
  pictureBreakAudioViewer.update(head);
 }else if(activeCaptureRoom!==room)forwardOwnHostAudioHead(newRole,head,room,(owned,localRoom)=>acceptRetainedHead(owned,'legacy',localRoom,generation,socket,true));
}
const programmePositions=createProgrammePositions();
const recordingClocks=new Map<string,CaptureRecording & {originLatestMonoMs:number}>();
let scoreReceipt:{signature:string;at:number}|undefined,lastProgrammeEdge='';
let activeCaptureRoom:ReturnType<typeof createLiveAudioRoom>|undefined;
let captureAudioFailure:string|undefined;
let activeRecordingId:string|undefined, audioInterrupted=false, programmeVideoToken:number|undefined, programmeAudioToken:number|undefined;
let videoPlayingEvidence:{token:number;src:string}|undefined;
const liveAudio=$<HTMLAudioElement>('programme-live-audio');
const alternateLiveAudio=$<HTMLAudioElement>('programme-live-audio-alternate');
const clipAudio=$<HTMLAudioElement>('clip-audio-player');
liveAudio.muted=true;alternateLiveAudio.muted=true;
const liveSoundEvidence=observeMediaPlaying(liveAudio,()=>renderProgramme());
const alternateLiveSoundEvidence=observeMediaPlaying(alternateLiveAudio,()=>renderProgramme());
const earlierSoundEvidence=observeMediaPlaying(clipAudio,()=>renderProgramme());
const clipSoundEvidence=observeMediaPlaying(clipVideo,()=>renderProgramme());
let refreshAutomaticAnchoring=()=>{};
const retainedTabSoundHold=createRetainedTabSoundHold();
const postHasSound = {
 video: observePostSound(clipVideo, () => sharedTabSound.refresh()),
 audio: observePostSound(clipAudio, () => sharedTabSound.refresh()),
};
const sharedTabToggle=document.getElementById('shared-tab-sound-toggle') as HTMLButtonElement|null;
const sharedTabNote=document.getElementById('shared-tab-sound-note');
const sharedTabSound=createSharedTabSound({document,postPlaying:()=>{
 const owner=programme.state.owner;
 return programmeSoundEnabled() && (!!savedPlaying || (owner==='video'||owner==='audio') && postHasSound[owner]());
},setRoomQuiet:syncProgrammeOutputMute,controlChanged:state=>{
 if(sharedTabToggle){
  sharedTabToggle.hidden=state==='hidden'||state==='unavailable';
  sharedTabToggle.dataset.state=state;
  sharedTabToggle.textContent=state==='muted'?'Unmute shared tab here':state==='blocked'?'Play shared tab here':'Mute shared tab here';
 }
 if(sharedTabNote){
  sharedTabNote.hidden=state==='hidden';
  sharedTabNote.textContent=state==='unavailable'?'Separate tab sound control is unavailable for this share.':'Only affects this device. Other people still receive the shared sound.';
 }
}});
sharedTabToggle?.addEventListener('click',()=>sharedTabSound.toggleLocalSound());
const programme=createProgrammePlayback({clickOnly:true,ports:{
 live:{mute:value=>{if(retainedAudio)retainedAudio.setMuted(value||edgeAudible||!programmeSoundEnabled()||!hostMonitorSafe()||sharedTabSound.quietRoom);else if(modernAudio)modernAudio.controller.setMuted(value||edgeAudible||!programmeSoundEnabled()||!hostMonitorSafe()||sharedTabSound.quietRoom);else programmeMute(liveAudio,value)},pause:()=>{if(retainedAudio){retainedTabSoundHold.cancel();retainedAudio.pause();return}modernAudio?.controller.setProgrammeIntent(deriveProgrammeAudioIntent(programme.state,streamSoundEnabled));activeViewer()?.pause({keepLatest:programme.state.intent!=='paused'});},play:()=>{if(!hostMonitorSafe()){setStreamSound(false);throw Error('Local sound requires a browser-tab share')}modernAudio?.controller.setProgrammeIntent(deriveProgrammeAudioIntent(programme.state,streamSoundEnabled));const a=activeViewer();if(!a)throw Error('Waiting for live sound');return a.play()},seekLatest:()=>{if(modernAudio){modernAudio.controller.seekLatest();return}const ranges=liveAudio.buffered;if(ranges.length){const end=ranges.end(ranges.length-1);liveAudio.currentTime=liveReturnPosition(ranges.start(ranges.length-1),end)}}},
 video:{mute:value=>programmeMute(clipVideo,value),pause:()=>clipVideo.pause(),play:()=>{requireSocialPlaybackAuthority();return clipVideo.play()}},
 audio:{mute:value=>programmeMute(clipAudio,value),pause:()=>clipAudio.pause(),play:()=>{requireSocialPlaybackAuthority();return clipAudio.play()}},
},get preservedLive(){
 // Legacy rooms have no retained ledger to commit or reserve. Once a retained
 // source has appeared, its protection persists until the room is left.
 if(roomProfile===CHAT_ROOM_PROFILE||!retainedAudio&&!retainedSourceSeen)return undefined;
 return {requiresReservation:()=>retainedAudio?!retainedTerminalConsumed(retainedAudio.status()):retainedSourceSeen,pauseCommitted:()=>retainedAudio?.pauseCommitted()??false,previewReservation:(e:PreservedEnvelope)=>retainedAudio?.previewReservation(e)??{ok:false as const},reserve:(e:PreservedEnvelope)=>retainedAudio?.reserve(e)??{ok:false as const}};
},changed:()=>renderProgramme(),automaticAudioBlocked:recoverBlockedAutomaticSound});
timelineView.setProgrammeTime((kind,id,position)=>{
 const status=activeViewer()?.status();
 if(!status?.recordingId||typeof status.receivedEdgeMs!=='number')return 'Programme position unknown';
 const ref=position();if(!ref)return 'Programme position unknown';
 const age=formatProgrammeAge(ref,{recordingId:status.recordingId,edgeMs:Math.floor(status.receivedEdgeMs)});
 return age==='Position unknown'?'Programme position unknown':`${kind==='clip'?'Clip ends':'Transcript ends'} ${age}`;
});
function recoverBlockedAutomaticSound(id:string,token:number){
 if(programmeAudioToken!==token||audioPlayer.origin!=='auto'||audioPlayer.selection?.clipId!==id)return;
 if(!programme.releaseBlockedAutomaticAudio(token))return;
 if(programmeAudioToken!==token||audioPlayer.origin!=='auto'||audioPlayer.selection?.clipId!==id||programme.state.selection)return;
 programmeAudioToken=undefined;
 if(!audioPlayer.releaseAutomaticBlock(id)&&audioPlayer.origin==='auto'&&audioPlayer.selection?.clipId===id)audioPlayer.stop('Sound is blocked. Enable sound to try again.');
}
const appMediaVolume=new WeakMap<HTMLMediaElement,{muted:boolean;volume:number}>();
function programmeMute(media:HTMLMediaElement,muted:boolean,_hostSilent=false){
 synchronisingSound=true;
 try{
  const quiet=edgeAudible||muted||!programmeSoundEnabled()||sharedTabSound.quietRoom||((media===liveAudio||media===alternateLiveAudio)&&!hostMonitorSafe());
  if(media.muted!==quiet||(!quiet&&media.volume===0)){
   media.muted=quiet;if(!quiet&&media.volume===0)media.volume=1;
   appMediaVolume.set(media,{muted:media.muted,volume:media.volume});
  }
 }finally{synchronisingSound=false}
}
function finishedClipStatus(reason:'ended'|'error'|'skipped'|undefined, liveEnded=false){
 const text=reason==='error'?'This highlight is unavailable.':reason==='skipped'?'Highlight skipped.':'Highlight finished.';
 return role==='viewer'?liveEnded?`${text} Shared sound has ended.`:`${text} Use Back to sound to return to shared sound.`:text;
}
function playingPost(){
 const {selection,intent}=programme.state;
 if(!selection?.ready||selection.origin!=='manual'||selection.finished||intent==='paused')return;
 return selection.kind;
}
function syncPostPlayback(){
 const kind=playingPost();
 $('room-live-player').toggleAttribute('data-post-video',kind==='video');
 edgePlayer?.setPostPlaying(!!savedPlaying||!!kind);
}
function renderProgramme() {
 syncPostPlayback();
 sharedTabSound.refresh();
 syncPictureBreakPlayback();
 if(role==='host'&&roomProfile!==CHAT_ROOM_PROFILE&&streamSoundEnabled&&!hostMonitorSafe())setStreamSound(false);
    refreshAutomaticAnchoring();
    directorScroll.layout(()=>{writeProgramme();renderRetainedSourceChoice()});
}
function writeProgramme() {
    renderBroadcastSound();
    const state = programme.state, status = activeViewer()?.status(), node = $('programme-state');
    if(state.intent==='paused')videoReport.cancel();
    if(state.selection?.kind==='video'&&(state.blocked==='video'||state.visual.blocked))videoReport.failed(state.selection.id,'blocked');
    if (!node)
        return;
    const edgeKey = status?.recordingId && typeof status.receivedEdgeMs === 'number' ? `${status.recordingId}:${Math.floor(status.receivedEdgeMs / 1000)}` : '';
    if (edgeKey !== lastProgrammeEdge) {
        lastProgrammeEdge = edgeKey;
        if (role)
            queueMicrotask(() => renderTimeline());
    }
    const terminalConsumed = retainedAudio ? retainedTerminalConsumed(retainedAudio.status()) : status?.sourceState === 'ended' && status?.native?.state === 'ended';
    const hasHighlight = !!state.selection || !!viewer.selection || audioPlayer.ownsPlayback;
    const liveElement=activeAudio(),liveControl=modernAudio?.controller.status().control;
    const observedSource = modernAudio ? modernAudio.playing() : (liveElement === alternateLiveAudio ? alternateLiveSoundEvidence.playing : liveSoundEvidence.playing);
    const videoPlaying=state.selection?.kind==='video'&&videoPlayingEvidence?.token===state.selection.token&&videoPlayingEvidence.src===clipVideo.src&&clipVideo.readyState>=3&&!clipVideo.paused&&!clipVideo.ended;
    const sourceSound = { ownsLive: state.owner === 'live', muted: !programmeSoundEnabled() || (liveControl?.muted??liveElement.muted), volume: liveControl?.volume??liveElement.volume, paused: liveElement.paused, ended: liveElement.ended, readyState: liveElement.readyState, nativeState: status?.native?.state, sourceState: status?.sourceState, stalled: status?.stalled, observedPlaying: observedSource };
    const selectedCard=state.selection&&clipOwner(state.selection.id)?.card;
    const silentGoal=state.selection?.kind==='video'&&!!selectedCard&&pictureOnlyGoal(selectedCard.caption);
    const pictureFinished = (reason: 'ended'|'error'|'skipped'|undefined) => finishedPictureStatus(reason, sourceSound, silentGoal);
    if (state.soundError)
        node.textContent = 'Sound could not be safely switched. Pause playback and try again.';
    else if (state.blocked)
        node.textContent = state.blocked === 'video' && state.owner === 'live' ? 'Clip sound blocked · source sound may continue. Press Play to retry.' : 'Sound is blocked. Press Play to retry.';
    else if (state.intent === 'paused')
        node.textContent = state.selection && !state.selection.finished ? 'Earlier clip paused on this device' : 'Paused on this device';
    else if (state.selection?.finished)
        node.textContent = state.selection.kind === 'video' ? pictureFinished(state.selection.finishReason) : finishedClipStatus(state.selection.finishReason, terminalConsumed);
    else if (role === 'host' && !streamSoundEnabled && !state.owner && !state.pending)
        node.textContent = 'Sound is muted on this device.';
    else if (state.intent === 'live' && !state.selection && !state.owner && !state.pending && state.live.available && state.live.decodable && state.live.startReady === false && !state.live.positionExpired && status?.sourceState === 'running')
        node.textContent = 'Building sound reserve…';
    else if (terminalConsumed && !state.selection && !state.owner && !state.pending)
        node.textContent = 'Shared sound has ended.';
    else if (videoPlaying)
        node.textContent = playingPictureStatus({owner: state.owner, enabled: programmeSoundEnabled(), muted: clipVideo.muted, volume: clipVideo.volume, observedPlaying: clipSoundEvidence.playing}, sourceSoundStatus(sourceSound),silentGoal);
    else if (state.selection?.kind === 'video' && !state.selection.finished && state.visual.blocked)
        node.textContent = 'Clip playback blocked · press Play this clip to retry.';
    else if (state.selection?.kind === 'video' && !state.selection.finished && (state.visual.playing || state.visual.pending))
        node.textContent = 'Earlier video ready · waiting for playback';
    else if (state.owner === 'live')
        node.textContent = sourceSoundStatus(sourceSound);
    else if (state.owner === 'audio')
        node.textContent = earlierAudioStatus(programmeSoundEnabled() && !clipAudio.muted && clipAudio.volume > 0, earlierSoundEvidence.playing);
    else if (status?.sourceState === 'ended' && !state.selection && state.intent === 'live')
        node.textContent = 'Sharing ended · waiting for final sound.';
    else
        node.textContent = state.pending ? 'Preparing sound…' : audioInterrupted ? 'Shared sound was interrupted.' : 'Waiting for shared sound.';
    if(state.intent==='paused'||state.selection?.kind!=='video'||state.selection.finished)videoPlayingEvidence=undefined;
    if(state.selection?.kind==='video'&&!state.selection.finished){
        if(state.soundError)streamStatus('Sound could not be safely switched. Pause playback and try again.');
        else if(state.visual.blocked)streamStatus('Playback needs your permission. Press Play this clip to continue.');
        else if(state.intent==='paused')streamStatus('Playback paused on this device.');
        else if(state.visual.pending)streamStatus('Preparing video…');
        else if(state.visual.playing){
            streamStatus(videoPlaying?'Playing clip.':'Video ready. Waiting for playback…');
        }
    }
    const returnCopy = returnToSoundCopy(!!retainedAudio, status?.sourceState === 'ended', !!terminalConsumed, !!state.live.decodable, !!state.live.positionExpired);
    const note = $('programme-live-note');
    if (note)
        note.textContent = [returnCopy.note, status?.detail].filter(Boolean).join(' ');
    const selection = state.selection;
    const position = selection ? positionForClip(selectedCard, programmePositions.get('clip', selection.id)) : undefined;
    const pos = $('programme-position');
    if (pos) {
        const age = selection ? formatProgrammeAge(position, status?.recordingId && typeof status.receivedEdgeMs === 'number' ? { recordingId: status.recordingId, edgeMs: Math.floor(status.receivedEdgeMs) } : undefined) : undefined;
        if (!selection) pos.textContent = state.owner === 'live' ? 'Following received sound.' : 'Programme position unknown.';
        else if (selection.finished) pos.textContent = selection.kind === 'video' ? pictureFinished(selection.finishReason) : finishedClipStatus(selection.finishReason, terminalConsumed);
        else if (age !== 'Position unknown') pos.textContent = `Recorded clip ends ${age}`;
        else pos.textContent = position ? formatRecordingWindow(position) : 'Recording time unknown';
    }
    for(const id of ['video-programme-position','audio-programme-position']){const label=$(id);if(label)label.textContent=pos?.textContent||'Programme position unknown.'}
    const score = $('programme-score-age'), latestScore = matchRoom.score();
    if (score) {
        score.hidden = !latestScore;
        score.textContent = latestScore && scoreReceipt?.signature === latestScore.signature ? `Earlier sharer-reported score received ${Math.max(0, Math.floor((performance.now() - scoreReceipt.at) / 1000))}s ago; it may be out of date${selection ? ' or ahead of this highlight' : ''}.` : 'Earlier sharer-reported score receipt time unknown.';
    }
    const back = $<HTMLButtonElement>('programme-back-live');
    const backLabel = returnCopy.label;
    if (back) {
        back.disabled = !role || (terminalConsumed && !hasHighlight);
        back.textContent = backLabel;
    }
    for(const id of ['video-back-live','audio-back-live']){const alias=$<HTMLButtonElement>(id);if(alias){alias.hidden=!role;alias.disabled=!role||(terminalConsumed&&!hasHighlight);alias.textContent=backLabel}}
    if (role)
        queueMicrotask(() => renderStreamControls());
}
function renderUsableProgrammeOrientation(){
 const orientation=$('programme-orientation');if(!orientation)return;
 const live=activeAudio(),liveReady=programme.state.live.decodable&&!live.error&&live.readyState>=3&&!!live.currentSrc&&live.getAttribute('src')===live.currentSrc;
 const video=viewer.selection,audio=audioPlayer.selection;
 const mediaReady=liveReady||!!video&&viewer.canPresent(video.clipId)||!!audio&&audioPlayer.canPresent(audio.clipId);
 // The existing stream status carries the waiting message. A decorative hero
 // must not stand in for programme content. Keep an actionable source choice.
 orientation.hidden=role==='viewer'&&!mediaReady&&$('programme-source-choice').classList.contains('hidden');
}
let policyAudioEpoch:string|null=null;
// A verified remote audio transfer demonstrates that the current peer path recovered.
function noteRemoteAudioDelivery(event: {kind: string; remoteVerifiedBytes: number}) {
 if (role !== 'viewer' || roomProfile !== CHAT_ROOM_PROFILE || !liveAudioRoom?.isActive() ||
     ws?.readyState !== WebSocket.OPEN || !hasUsablePeer() || event.kind !== 'complete' ||
     !Number.isSafeInteger(event.remoteVerifiedBytes) || event.remoteVerifiedBytes <= 0) return;
 recoveryAttempts = 0;
}
let syncingProgrammeAudio=false;
let lastAudioQualityDecision: {atMs:number;profile:'aac96'|'aac48mono';reason:string;capacityBytesPerSecond:number|null}|undefined;
function syncProgrammeLive() {
 if (!role || roomProfile !== CHAT_ROOM_PROFILE || syncingProgrammeAudio) return;
 syncingProgrammeAudio = true;
 try {
  const status = activeViewer()?.status(), recording = status?.recordingId ?? null;
  const modern = modernAudio?.controller, modernDetails = modern?.status();
  const retained = retainedAudio?.status(), quality = adaptiveRetainedAudio?.qualityStatus();
  if(retainedSourceChoice?.state().busy){programme.setLive({sourceId:null,available:false,connected:!!liveAudioRoom,decodable:false,startReady:false});return;}
  const details = quality && retained ? {
   profile: quality.profile, transition: quality.stage, recordingId: retained.identity?.recordingId ?? null,
   native: retained.playback.native, bufferSeconds: status?.bufferSeconds ?? 0, stalled: status?.stalled ?? false,
   sourceState: status?.sourceState ?? 'unknown',
   verifiedMediaObjects: retained.receiver.verifiedMediaObjects,
   verifiedPayloadBytesPerSecond: retained.receiver.verifiedPayloadBytesPerSecond,
   lastVerifiedMonoMs: retained.receiver.lastVerifiedMonoMs,
  } : modernDetails;
  if(retained?.failed&&quality&&['parked','idle'].includes(quality.stage)&&recording&&liveAudioRoom&&ws)offerRetainedSource(recording,liveAudioRoom,session,ws,'recovery');
  if(quality&&liveAudioRoom?.isActive()&&audioPolicy?.settings.enabled)subscribeRetainedAudio(liveAudioRoom,audioPolicy.settings.initialProfile,quality);
  const at = performance.now();
  if (recording !== policyAudioEpoch) {
   policyAudioEpoch = recording;
   roomDelivery.current.resetLiveAudio(); audioPolicy?.resetPath(); audioControlCost.reset();
   lastActiveAudioProfile = undefined; lastAudioQualityDecision = undefined;
  }
  const transitioning = !!details && details.transition !== 'idle';
  // Long tail playback still permits safely reserved sounding highlights.
  const protectTransition = quality ? !['idle', 'draining', 'parked'].includes(quality.stage) : transitioning;
  const roomRunning = !!liveAudioRoom && [liveAudioRoom.currentHead(), liveAudioRoom.currentRenditionHead('aac96'), liveAudioRoom.currentRenditionHead('aac48mono')].some(head => head?.state === 'running');
  const required = status?.sourceState === 'running' || roomRunning || !!(retained && retainedHead && needsRetainedReception(retained.receiver.phase));
  const controlRate = audioControlCost.estimate(at), profile = details?.profile;
  const costStable = quality ? ['idle','parked'].includes(quality.stage) : !transitioning;
  const cost = costStable && details && profile && details.verifiedMediaObjects !== undefined && details.verifiedPayloadBytesPerSecond != null && details.lastVerifiedMonoMs != null && controlRate !== null ? {
   profile, verifiedMediaObjects: details.verifiedMediaObjects, payloadBytesPerSecond: details.verifiedPayloadBytesPerSecond,
   controlBytesPerSecond: controlRate, atMs: details.lastVerifiedMonoMs, transitioning: false,
  } : undefined;
  roomDelivery.current.setLiveAudio({required:false});
  viewer.setAutomaticHeld(false);
  modern?.setProgrammeIntent(deriveProgrammeAudioIntent(programme.state, programmeSoundEnabled()));
  const buffered = status?.native?.buffered ?? [];
  const usableGraph = !modernDetails || modernDetails.transition !== 'unknown' && modernDetails.control.automationKnown;
  const nativeReady = usableGraph && buffered.length > 0 && !status?.joiningLatest && !!status?.native && !['error', 'closed', 'ended'].includes(status.native.state);
  programme.setLive({sourceId: recording, available: buffered.length > 0, decodable: nativeReady,
   connected: !!liveAudioRoom && (!!liveAudioRoom.currentHead() || !!liveAudioRoom.currentRenditionHead('aac96') || !!liveAudioRoom.currentRenditionHead('aac48mono')),
   startReady: hostLiveStartReady(role,programmeSoundEnabled()&&hostMonitorSafe(),status?.startReady ?? false), returnReady: hostLiveStartReady(role,programmeSoundEnabled()&&hostMonitorSafe(),status?.returnReady),
   ...adaptiveRetainedAudio?.programmeAvailability(), positionExpired: !!status?.positionExpired});
  if ((modern || adaptiveRetainedAudio) && details && audioPolicy) {
   if (details.native && details.verifiedMediaObjects && details.verifiedMediaObjects > 0) {
    if (lastActiveAudioProfile && lastActiveAudioProfile !== details.profile) audioPolicy.switched(at);
    lastActiveAudioProfile = details.profile;
   }
   const main = liveAudioRoom?.currentRenditionHead('aac96');
   const duration = main ? main.media.reduce((sum, descriptor) => sum + descriptor[2], 0) / main.map.timescale : 0;
   const bytes = main ? main.media.reduce((sum, descriptor) => sum + descriptor[3], 0) : 0;
   const mainPayload = Math.max(12000, duration > 0 ? bytes / duration : 0), mainCost = mainPayload + (controlRate ?? 4096);
   const decision = audioPolicy.choose({atMs: at, profile: details.recordingId ? details.profile : null,
    bufferSeconds: details.bufferSeconds ?? 0, stalled: !!details.stalled,
    playing: programme.state.owner === 'live' && !activeAudio().paused,
    paused: deriveProgrammeAudioIntent(programme.state, programmeSoundEnabled()) !== 'live', transitioning,
    mainCostBytesPerSecond: mainCost, mainPayloadBytesPerSecond: mainPayload,
    hasMain: main?.state === 'running' || liveAudioRoom?.currentHead()?.state === 'running',
    hasSmall: liveAudioRoom?.currentRenditionHead('aac48mono')?.state === 'running', activeSourceState: details.sourceState});
   lastAudioQualityDecision = {...decision, atMs: at};
   if (details.transition === 'idle' && decision.profile !== details.profile) (adaptiveRetainedAudio ?? modern)?.requestProfile(decision.profile);
  }
  if (audioPlayer.origin === 'auto' && programme.state.intent === 'live' && programme.state.live.available && programme.state.live.decodable && !programme.state.live.positionExpired) {
   if (programmeAudioToken) programme.clipEnded(programmeAudioToken);
   audioPlayer.stop('Live sound is available again.');
  }
 } finally { syncingProgrammeAudio = false; }
}
function programmeSelected(kind:ClipKind,id:string,origin:'auto'|'manual'){
 if(kind==='video'&&origin==='manual'&&audioPlayer.hasReleasedAutomatic)audioPlayer.stop();
 const token=programme.selectClip(kind,id,origin);
 const selected=programme.state.selection;
 if(!token||selected?.token!==token||selected.kind!==kind||selected.id!==id)return undefined;
 if(origin==='manual')keptPage?.pause();
 if(kind==='video')programmeVideoToken=token;else programmeAudioToken=token;
 return token;
}
function programmeReady(kind:ClipKind,id:string,origin:'auto'|'manual',proof?:ClipReadyProof){let token=kind==='video'?programmeVideoToken:programmeAudioToken;const selection=programme.state.selection;if(!token||selection?.token!==token||selection.id!==id||selection.origin!=='manual'||origin!=='manual')return undefined;if(token){if(kind==='video'&&proof)programme.setVideoSound(token,{sound:proof.audioTrack==='supported'?'recorded':'live',hasVerifiedAudio:proof.audioTrack==='supported'});const card=allClips().find(c=>c.clipId===id);const seconds=proof?.durationSeconds??(card?.durationMs??0)/1000;const recoverySeconds=10;const envelope=seconds>0&&Number.isFinite(seconds)&&seconds<=180.25?{clipSeconds:seconds,recoverySeconds,maxBytesPerSecond:PROGRAMME_AUDIO_SOURCE_ENVELOPE.maxBytesPerSecond,maxFragments:Math.ceil((seconds+recoverySeconds)/PROGRAMME_AUDIO_SOURCE_ENVELOPE.minFragmentSeconds)+1}:undefined;programme.clipReady(token,envelope)}return token}
function programmeEnd(kind:ClipKind,id:string,reason:'ended'|'error'){const token=kind==='video'?programmeVideoToken:programmeAudioToken;if(token&&programme.state.selection?.id===id){if(reason==='ended')programme.clipEnded(token);else programme.clipError(token)}}
function programmePause(kind:ClipKind){if(kind==='video'){if(programme.state.intent==='paused')return true;if(audioPlayer.selection&&!audioPlayer.ownsPlayback)audioPlayer.stop();programme.pauseVisual();return false}if(programme.state.owner===kind){explicitProgrammePause=true;programme.pause();return false}return true}
function programmeResume(){programme.resume()}
function rememberSelectedPost(id:string){const card=allClips().find(c=>c.clipId===id);if(!card?.manifest?.sha256)return;durableViewing?.update('selected',{post:id,asset:card.manifest.sha256,expires:card.expiresAtMs});timelineView.selectDurablePost(id)}
const currentKeptMedia=(id:string)=>keptPage?.legacyCurrent(id)??true;
function playTimelineAudio(id:string){
 if(!currentKeptMedia('audio:'+id))return;
 viewer.cancelPendingBookmarkPlay();
 try{requireSocialPlaybackAuthority()}catch{return}
 videoReport.cancel();rememberSelectedPost(id);audioPlayer.stop();
 const previous=viewer.ownership;
 if(previous?.origin==='manual')viewer.request(previous.clipId,'skip');
 explicitProgrammePause=false;
 if(!programmeSelected('audio',id,'manual')||programme.state.intent==='paused')return;
 // Selection establishes the current Play intent. A newer pause during its
 // callbacks wins; a redundant resume here would undo that newer decision.
 audioStage.follow();audioPlayer.select(id);audioStage.reveal();
}
function requestTimelineClip(id:string,action:'get'|'play'|'skip',presentation?:Parameters<typeof viewer.request>[2]){
 if(action!=='skip'&&!currentKeptMedia(presentation?'replay:'+presentation.id:'clip:'+id))return;
 if(action==='play'){try{requireSocialPlaybackAuthority()}catch{return}}
 if(action!=='skip'&&!presentation&&!hasPlayableClip(id)&&keptPage?.playVideo?.('clip:'+id))return;
 if(action==='skip')videoReport.cancel(id);
 if(action==='play'){videoReport.start(id);rememberSelectedPost(id);audioPlayer.stop();explicitProgrammePause=false}
 viewer.request(id,action,presentation);
}

const mediaAnchoring=createMediaAnchoring($('session-panel'));
const videoFollowing=mediaAnchoring.owner('video'),audioFollowing=mediaAnchoring.owner('audio'),automaticFollowing=mediaAnchoring.automatic('automatic');
const composerScrollReserve=createComposerScrollReserve([$('chat-text'),$('chat-name')],$('room-rail'));
createRoomComposerLayout($('room-composer'),{
 write:change=>directorScroll.write(change),
 readableBottom:field=>readableViewport($('room-composer'),false,field).bottom,
});
const chatStorage={getItem:(key:string)=>{try{return localStorage.getItem(key)}catch{return null}},setItem:(key:string,value:string)=>{try{localStorage.setItem(key,value)}catch{/* Recent emoji are a convenience. */}}};
const chatPanel=createChatPanel($('room-composer'),{input:$<HTMLInputElement>('chat-text'),storage:chatStorage,canReply:()=>!!role&&[...chatReady].some(id=>peers.has(id))});
$('tab-home').addEventListener('click',()=>chatPanel.close());
// Talking in the room (ADR-130): a live call between the people who choose Talk, on its own peer links.
const voiceName=(id:string)=>[...feed.entries].reverse().find(entry=>entry.author===id&&!!entry.name)?.name??(peers.get(id)?.role==='host'?'The host':'');
const voiceView=createVoiceView({talk:$<HTMLButtonElement>('voice-talk'),label:$('voice-talk-label'),leave:$<HTMLButtonElement>('voice-leave'),bar:$('voice-bar'),people:$('voice-people'),status:$('voice-status'),audio:$('voice-audio')},
 {name:voiceName,press:()=>{if(!guestCameraOnAir())void voice.press()},leave:()=>voice.leave(),
  pressBlocked:()=>guestCameraOnAir()?'Your Talk microphone is muted while your camera is on air.':''});
const voice=createVoiceRoom({selfId:()=>selfId,peers:()=>role&&roomProfile===CHAT_ROOM_PROFILE?[...chatReady].filter(id=>peers.has(id)):[],send:(peer,raw)=>activeEngine()?.sendChat(peer,raw)??false,
 iceServers:()=>currentIceServers(roomIceServers).slice(),play:(peer,stream)=>voiceView.play(peer,stream),changed:()=>{voiceView.render(voice.state());
  // Whether the host hears a guest in the Next panel depends on whether they are heard in Talk (ADR-137).
  if(role==='host'&&deskOpen)renderDeskNext(deskGuests())}});
const voicePossible=typeof RTCPeerConnection==='function'&&typeof navigator.mediaDevices?.getUserMedia==='function';
// Guests' sources on the host's desk (ADR-137). A guest's picture and sound come to the host over one direct link;
// the host shares what arrives as it shares its own camera.
const deskPossible=typeof RTCPeerConnection==='function';
// Host: the guest chosen to go on air, the one whose source is being shared, and the tracks given to the capture path.
let guestPick:string|undefined,guestPending:{peer:string;kind:DeskSourceKind}|undefined,guestOnAir:{peer:string;kind:DeskSourceKind}|undefined,guestCaptureStream:MediaStream|undefined,deskOpen:string|undefined,deskSyncing=false;
// Guest: whether the offer form is open, which way a phone's camera faces, and whether going on air muted Talk.
let guestFormOpen=false,guestFacing:'environment'|'user'='environment',deskMutedTalk=false;
const desk=createDeskRoom({selfId:()=>selfId,isHost:()=>role==='host',
 host:()=>role==='viewer'&&roomProfile===CHAT_ROOM_PROFILE?[...chatReady].find(id=>peers.get(id)?.role==='host'):undefined,
 peers:()=>role&&roomProfile===CHAT_ROOM_PROFILE?[...chatReady].filter(id=>peers.has(id)):[],send:(peer,raw)=>activeEngine()?.sendChat(peer,raw)??false,
 iceServers:()=>currentIceServers(roomIceServers).slice(),changed:()=>deskChanged(),stream:()=>deskChanged(),lost:peer=>guestLost(peer),air:(on,kind)=>guestAir(on,kind)});
const clipStage=createClipCardStage({
 playback:$('clip-playback'),media:clipVideo,parking:$('clip-player-parking'),timeline:$('room-timeline'),
 jump:$<HTMLButtonElement>('stream-playing-jump'),target:selection=>timelineView.mediaTarget(selection),
 ready:()=>!!clipVideo.getAttribute('src')&&!clipVideo.classList.contains('hidden'),
 ownsDirectorScroll:()=>directorScroll.ownsWindow(),moveOwned:target=>directorScroll.move(target,'nearest'),
 onFollowingMediaChange:active=>{videoFollowing(active)},
});

clipAudio.muted=true;clipAudio.controls=false;
const audioStage=createClipCardStage({playback:$('audio-playback'),media:clipAudio,parking:$('audio-player-parking'),timeline:$('room-timeline'),jump:$<HTMLButtonElement>('stream-audio-jump'),target:selection=>timelineView.audioMediaTarget(selection.clipId),ready:()=>!!clipAudio.getAttribute('src'),ownsDirectorScroll:()=>directorScroll.ownsWindow(),moveOwned:target=>directorScroll.move(target,'nearest'),onFollowingMediaChange:active=>{audioFollowing(active)}});
function clearRetainedClipCue(){const cue=$('clip-reconnect-cue');if(cue){cue.hidden=true;cue.textContent='';refreshMountedWatchStatus()}}
function showRetainedClipCue(){
 const cue=$('clip-reconnect-cue');if(!cue||!localSocialPlaybackCurrent()||!viewer.playbackSelection||!clipVideo.paused)return;
 const position=clipVideo.readyState>=1&&clipVideo.currentSrc===clipVideo.getAttribute('src')&&Number.isFinite(clipVideo.currentTime)&&clipVideo.currentTime>=0?Math.floor(clipVideo.currentTime):undefined;
 const at=position===undefined?'':` at ${formatClipPosition(position)}`;
 const action=programme.state.intent==='paused'?(programme.visualPaused?'Resume stream, then choose Play this clip.':'Resume stream to continue.'):'Play this clip to continue.';
 cue.textContent=`Reconnected. Clip paused${at}. ${action}`;cue.hidden=false;refreshMountedWatchStatus();renderStreamControls();
}
function streamStatus(text:string){
 directorScroll.layout(()=>writeStreamStatus(text));
}
function writeStreamStatus(text:string){
 for(const id of ['watch-status','stream-status']){const element=$(id);if(element)element.textContent=text;}
 refreshMountedWatchStatus();
}
function refreshMountedWatchStatus(){const status=$('watch-status'),playback=$('clip-playback');if(status&&playback)updateMountedWatchStatus(status,playback,roomProfile===CHAT_ROOM_PROFILE,!$('clip-reconnect-cue').hidden)}
function renderStreamControls(){
 directorScroll.layout(writeStreamControls);
}
function writeStreamControls(){
 syncFiniteClipControls();
 const hold=role==='viewer'&&roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN&&viewer.enabled&&viewer.mode==='highlights'&&!viewer.suspended&&!viewer.held&&!viewer.userPaused&&!viewer.canResume&&!viewer.hasManualIntent&&!viewer.ownership&&viewer.automaticWait?.reason==='delivery-budget';timelineView.setFeedNoticeVisible($('delivery-hold-note'),!!hold);
 const start=$<HTMLButtonElement>('watch-start'),pause=$<HTMLButtonElement>('watch-stop'),p=programme.state;
 const needsPlay=p.intent==='paused'||!!p.blocked;
 start.hidden = p.intent !== 'paused' && !p.blocked && (viewer.enabled || !!p.owner || !!p.pending);
 start.textContent = p.intent === 'paused' && (explicitProgrammePause || !$('clip-reconnect-cue').hidden) ? 'Resume stream' : p.blocked ? 'Play sound' : 'Start stream';
 pause.textContent = 'Pause stream';
 pause.hidden = p.intent === 'paused' || (!viewer.enabled && !p.owner && !p.pending);

 const resume=$<HTMLButtonElement>('audio-resume'),canResumeAudio=audioPlayer.canResume||(p.selection?.kind==='audio'&&!p.selection.finished&&needsPlay);resume.hidden=!canResumeAudio;resume.disabled=!canResumeAudio;
 const videoResume=$<HTMLButtonElement>('watch-resume'),canResumeVideo=p.intent!=='paused'&&(viewer.canResume||(p.selection?.kind==='video'&&!p.selection.finished&&p.visual.blocked));if(videoResume){videoResume.hidden=!canResumeVideo;videoResume.disabled=!canResumeVideo;}
 for(const [id,kind] of [['watch-pause-current','video'],['audio-pause-current','audio']] as const){const nearby=$<HTMLButtonElement>(id);if(nearby){nearby.hidden=needsPlay||(kind==='video'?(!p.visual.playing&&!p.visual.pending):(p.owner!==kind&&p.pending!==kind));nearby.disabled=nearby.hidden}}
 const button=$<HTMLButtonElement>('stream-sound');
 const selectedVideo=viewer.playbackSelection?.clipId??(p.selection?.kind==='video'?p.selection.id:undefined);
 const videoCard=selectedVideo?clipOwner(selectedVideo)?.card:undefined;
 $<HTMLButtonElement>('video-sound').hidden=!!videoCard&&pictureOnlyGoal(videoCard.caption);
 const soundCopy=roomProfile===CHAT_ROOM_PROFILE?{label:programmeSoundEnabled()?'Mute post':'Unmute post',note:''}:soundControlCopy(p,programmeSoundEnabled());
 button.textContent=soundCopy.label;
 button.setAttribute('aria-pressed',String(programmeSoundEnabled()));
 for(const id of ['video-sound','audio-sound']){const alias=$<HTMLButtonElement>(id);alias.textContent=button.textContent;alias.setAttribute('aria-pressed',String(programmeSoundEnabled()));alias.disabled=button.disabled}
 button.disabled=false;
 for(const id of ['stream-sound-note','video-sound-note']){const note=$(id);if(note)note.textContent=soundCopy.note;}
}
const transcripts=createTranscriptRoom(entry=>{if(timeline.addTranscript(entry))timelineView.announce('transcript')},persistRoomText);
// Reuse one signer queue across source changes; cancellation must not create parallel signing.
const transcriptPublisher=createLiveTranscriptPublisher();
let editorClipSource:ReturnType<typeof createEditorClipSource>|undefined;
const commentary=createCommentaryRoom(entry=>{timeline.addCommentary(entry)},entry=>{editorClipSource?.issued(entry);if(highlights.enabled&&entry.kind==='key-moment')programmeStillCapture.noteMoment()},persistRoomText);
const commentaryController=createCommentaryController();
const transcriptEventSelection=createTranscriptEventSelection();
const localEventProvenance=createLocalEventProvenance();
/** Bounded, read-only lineage for the existing local test harness. */
function testEventProvenance(clipId:unknown){
 if(role!=='host'||typeof clipId!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(clipId)||!roomId||!sourceKey)return null;
 const card=clips.list().find(c=>c.clipId===clipId&&c.roomId===roomId&&c.sourceKey===sourceKey);
 if(!card)return null;
 const lookup={scope:{roomId,sourceKey},subject:(id:string)=>transcripts.list().find(t=>t.id===id),position:(id:string)=>programmePositions.get('transcript',id)};
 const found=localEventProvenance.get(clipId,lookup),event=found?.event;
 if(!event||!Array.isArray(event.evidence)||event.evidence.length<1||event.evidence.length>2)return null;
 const subjects=[];
 for(const ref of event.evidence){
  if(typeof ref.quote!=='string'||ref.quote.length<1||ref.quote.length>200)return null;
  const transcript=lookup.subject(ref.id),position=lookup.position(ref.id);
  if(!transcript||!position||typeof transcript.text!=='string'||transcript.text.length>500)return null;
  subjects.push({transcript:structuredClone(transcript),position:structuredClone(position)});
 }
 const clipPosition=programmePositions.get('clip',clipId);
 return {scope:{roomId,sourceKey},card:{clipId:card.clipId,signature:card.signature},current:found!.current,event:structuredClone(event),subjects,clipPosition:clipPosition?structuredClone(clipPosition):null};
}
timelineView.setFragmentPositionSnapshot(()=>{
 const snapshotSession=session;
 const clipSnapshot=new Map(clips.list().map(card=>[card.clipId,card]));
 const transcriptSnapshot=new Map(transcripts.list().map(entry=>[entry.id,entry]));
 if(snapshotSession!==session)return ()=>undefined;
 const positions=programmePositions.snapshot((kind,id)=>{
  if(kind==='clip'){const card=clipSnapshot.get(id);return card?{signature:card.signature,expiresAtMs:card.expiresAtMs,durationMs:card.durationMs}:undefined}
  const entry=transcriptSnapshot.get(id);return entry?{signature:entry.signature,durationMs:entry.endMs-entry.startMs}:undefined;
 });
 if(snapshotSession!==session)return ()=>undefined;
 return (kind,id)=>positions.get(`${kind}:${id}`);
});
timelineView.setEventEvidence(id=>{
 const result=localEventProvenance.get(id,{scope:{roomId,sourceKey},subject:key=>transcripts.list().find(t=>t.id===key),position:key=>programmePositions.get('transcript',key)});
 if(!result)return;
 return `Selected on this device from the transcript: ${result.event.evidence.map(ref=>`“${ref.quote}”`).join(' · ')}. ${result.current?'Timing is estimated.':'The transcript or its recording position has since changed or is unavailable.'}`;
});
const aiRequests=createAiRequestQueue();
// Reports are written beside the live desk on their own line to the gateway, so neither waits for the other (ADR-114).
const reportRequests=createAiRequestQueue(),reportDesk=createReportDesk(),roomQuestions=createRoomQuestions();
let reportRoomName='',reportPlaceTimer:ReturnType<typeof setTimeout>|undefined;
const clipCaptionController=createClipCaptionController();
const audioController=createClipAudioAssetController();
const clipStillController=createClipStillController();
/** Recognised speech is shown in the room only on a device opted in for testing (ADR-111). */
function transcriptPostsWanted(){try{return localStorage.getItem('same-end-transcript-posts')==='1'}catch{return false}}
function captionFor(card:ClipCard|undefined, allowSource=transcriptPostsWanted()){
 if(!card?.manifest)return undefined;
 const reading=card.roomId===roomId&&card.sourceKey===sourceKey?clipCaptions.readFor(card.clipId):undefined;
 const description=reading&&chooseClipDescription(card,reading.caption,reading.recognition?[reading.recognition]:[],reading.passages?[reading.passages]:[]);
 return allowSource?description:reportingClipDescription(description);
}
const pendingSpeechCaptions=new Map<string,{source:TranscriptSource;focus?:ClipFocus}>();
const clipReader=createClipEnrichmentReader((id,signal)=>clips.audioInput(id,signal),id=>clips.list().find(c=>c.clipId===id)?.signature);
const renditionController=createClipRenditionController();
const hostRenditionAudioGate=createHostRenditionAudioGate();
const renditionEncoder=createClipRenditionExperiment(()=>{
 const asset=renditionWorkerAsset(config.renditionWorker);
 if(!asset||typeof Worker!=='function')throw Error('Smaller video encoding unavailable');
 return new Worker(asset.path,{type:'classic'});
});
function attachRenditionPreparation(current:()=>boolean){
 // Only the browser that owns this recording may create or sign its smaller copy.
 if(role!=='host')return;
 renditionController.detach();
 if(!cloudLadderEnabled()&&(!renditionWorkerAsset(config.renditionWorker)||typeof Worker!=='function'))return;
 const publishPrepared=clips.publishRendition;

 renditionController.attach({...cloudLadderEnabled()?{limits:{bytes:32*1024*1024,durationMs:180000,objects:96}}:{},current,card:id=>clips.list().find(c=>c.clipId===id),
  read:async(id,signal)=>{const input=await clipReader.read(id,signal);if(!input.manifestBytes)throw Error('Verified clip manifest unavailable');return {...input,manifestBytes:input.manifestBytes}},
  convert:async input=>{
   const control=cloudLadderControl,setting=config.mediaLadder;if(cloudLadderEnabled()&&control&&setting){try{const client=createMediaLadderCloudClient({request:control.request(input.parent.sourceKey),storageOrigin:setting.storageOrigin});return await client.prepare(input,['tiny'],child=>publishPrepared(input.parent,child.objects,child.durationMs,input.signal,input.current,child.profile).then(()=>{}))}catch{if(!input.current()||input.signal.aborted)return {available:false,reason:'cancelled'};}}
   return renditionEncoder.convert(input);
  },
  publish:publishPrepared});
 syncHostRenditionPressure();
}
function syncHostRenditionPressure(){
 if(role!=='host'||roomProfile!==CHAT_ROOM_PROFILE)return;
 // Audio embedded in a captured post does not start a programme-sound publisher.
 const required=!!activeRecordingId&&liveAudioRoom?.sourceCaptureId()===activeRecordingId;
 if(!required){renditionController.setHeld(hostRenditionAudioGate.held({required:false,failed:false}));return}
 let held=true;
 try{
  const head=liveAudioRoom?.currentHead(),progress=liveAudioRoom?.stats();
  held=hostRenditionAudioGate.held({required:true,failed:audioInterrupted||!!captureAudioFailure,expectedEpoch:activeRecordingId,epoch:head?.epochId,state:head?.state,edgeMs:progress?.commonEdgeMs,headAgeMs:progress?.headAgeMs});
 }catch{/* Unavailable source health cannot admit optional conversion. */}
 renditionController.setHeld(held);
}
function playableVideoMime(mime?:string){return !mime||typeof MediaSource!=='undefined'&&MediaSource.isTypeSupported(mime)}
function playableLadderChild(room:typeof clips,id:string,child:ClipCard){const mime=room.representationCandidates(id).find(x=>x.card.clipId===child.clipId)?.profile?.mime;return playableVideoMime(mime)}
function fallbackClipRepresentation(id:string){
 const owner=clipOwner(id);if(!owner)return;
 const child=(clips).fallbackChild(id);
 if(!child||'waitMs' in child)return child;
 return clipAssetOwner(child.clipId)?.card===owner.card&&playableLadderChild(clips,id,child)?child:undefined;
}
function recoveryClipRepresentation(id:string,failed:ClipCard,localOnly:boolean){
 const owner=clipOwner(id);if(!owner)return;
 return (clips).recoveryChild(id,{
  failed,localOnly,eligible:(child,profile)=>clipAssetOwner(child.clipId)?.card===owner.card&&playableVideoMime(profile?.mime)
 });
}
function savedClipRepresentation(id:string,hash:string){
 const owner=clipOwner(id);if(!owner)return;
 const room=clips;
 const asset=room.localRepresentationByHash(id,hash);
 if(asset&&clipAssetOwner(asset.clipId)?.card===owner.card&&(asset.clipId===id||playableLadderChild(room,id,asset)))return asset;
}
function bookmarkedLocalVideo(parent:ClipCard,sessionBookmark?:string){
 if(mediaPreference()!=='auto'||clipOwner(parent.clipId)?.card.signature!==parent.signature)return;
 const hash=sessionBookmark??durableViewing?.pausedVideoAsset(parent.clipId,parent.expiresAtMs,parent.durationMs/1000);
 return hash?savedClipRepresentation(parent.clipId,hash):undefined;
}
function chooseClipRepresentation(id:string){
 const owner=clipOwner(id);if(!owner)return;
 const room=clips;
 const candidates=room.representationCandidates(id);
 const at=performance.now(),policy=roomDelivery.current,snapshot=policy.snapshot(at),health=policy.liveAudioHealth(at);
 const width=Math.max(1,clipVideo.clientWidth||Math.min(innerWidth,960));
 const connection=(navigator as Navigator&{connection?:{effectiveType?:string;saveData?:boolean}}).connection;
 const compactScreen=typeof matchMedia==='function'&&matchMedia('(max-width: 600px), (pointer: coarse) and (max-height: 600px)').matches;
 const choice=selectMediaRung(candidates.map(({card,profile,savedBytes})=>({
  id:card.clipId,kind:'video' as const,bytes:card.totalBytes+card.manifest.lengthBytes,savedBytes,durationMs:card.durationMs,
  ...(profile?{width:profile.width,height:profile.height}:card.clipId!==id?{width:320,height:180}:{}),
  quality:card.clipId===id?10000:profile?.width??320,
  tinyVideo:profile?profile.name==='tiny':card.clipId!==id,local:room.has(card.clipId),available:room.available(card.clipId)>0,
  compatible:playableVideoMime(profile?.mime)
 })),{
  preference:mediaPreference(),screenWidth:width,screenHeight:width*9/16,pixelRatio:Math.min(1.5,devicePixelRatio||1),
  compactScreen,slowConnection:['slow-2g','2g','3g'].includes(connection?.effectiveType??''),
  bytesPerSecond:snapshot.confidence>=2?snapshot.estimatedBytesPerSecond:undefined,
  audioReserveBytesPerSecond:health.required?health.reserveBytesPerSecond:0,
  criticalAudio:health.required&&health.critical,saveData:connection?.saveData===true
 });
 const selected=candidates.find(candidate=>candidate.card.clipId===choice?.id)?.card;
 return selected&&selected.clipId!==id&&clipAssetOwner(selected.clipId)?.card===owner.card?selected:owner.card;
}

const programmeStills=createProgrammeStillRoom(card=>timeline.addProgrammeStill(card));
const programmePictures=createProgrammeStillViewer({
 bulkClock:()=>engine?.bulkClock,
 list:programmeStills.list,has:programmeStills.has,available:programmeStills.available,download:programmeStills.download,
 current:()=>!!role&&roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN,
 holdRemoteAutomatic:holdAutomaticFeedTransfers,
 delivery:()=>roomDelivery.current,changed:()=>queueMicrotask(()=>{selectedMediaShare?.authorityChanged();renderClips()}),
});
let programmeStillContextSince=0;
const directoryCoverPublisher=createDirectoryCoverPublisher(directoryRequest);
function coverFromCurrentFeed() {
 if (role!=='host' || !directoryCoverPublisher.needsFirstPhoto(roomId)) return;
 const latest = programmeStills.localSnapshot().filter(({bytes,card})=>
  bytes && card.roomId===roomId && card.sourceKey===sourceKey && card.expiresAtMs>Date.now()
 ).sort((a,b)=>b.card.capturedAtMs-a.card.capturedAtMs)[0];
 if (latest?.bytes) directoryCoverPublisher.offer({roomId,capturedAtMs:latest.card.capturedAtMs,bytes:latest.bytes});
}
function showOwnRoomName(name:string,page?:PageConnection) {
 const form=$<HTMLFormElement>('room-rename');
 if(!form)return;
 form.hidden=!page?.privateKey||!isPlaceholderName(name);
 form.onsubmit=null;
 if(form.hidden||!page)return;
 const input=$<HTMLInputElement>('room-rename-input'),status=$('room-rename-status');
 input.value='';status.textContent='';
 const button=form.querySelector?.('button');
 if(button)button.disabled=false;
 const generation=session;
 const current=()=>generation===session&&role==='host'&&roomId===page.roomId&&currentPageConnection()===page;
 let saving=false;
 form.onsubmit=event=>{
  event.preventDefault();
  if(saving||!current())return;
  const checked=checkRoomName(input.value);
  if('problem' in checked){status.textContent=checked.problem;input.focus();return;}
  saving=true;
  if(button)button.disabled=true;
  status.textContent='Saving name…';
  void (async()=>{
   await hostRoomAccess.rename(page.roomId,checked.name);
   if(!current())return;
   await renameOwnerPage(page.roomId,checked.name);
   if(!current())return;
   setUnifiedRoomName(checked.name);
   form.hidden=true;
   status.textContent='';
   void refreshPageHome(config?.persistentPages===1,true,false);
  })().catch(()=>{
   if(current())status.textContent='The name could not be confirmed. Try saving it again.';
  }).finally(()=>{
   saving=false;
   if(current()&&button)button.disabled=false;
  });
 };
}
function renameOwnRoom(title:string){
 const page=currentPageConnection();
 if(role!=='host'||!page?.privateKey||page.roomId!==roomId||isPlaceholderName(title))return;
 void renameOwnerPage(page.roomId,title).then(()=>{
  if(currentPageConnection()!==page||role!=='host'||roomId!==page.roomId)return;
  const form=$<HTMLFormElement>('room-rename');
  if(form&&!form.querySelector?.('button')?.disabled)form.hidden=true;
  void refreshPageHome(config?.persistentPages===1,true,false);
 }).catch(()=>{});
}
async function publishProgrammePhoto(...args:Parameters<typeof programmeStills.publish>) {
 const card=await programmeStills.publish(...args);
 directoryCoverPublisher.offer({roomId:card.roomId,capturedAtMs:card.capturedAtMs,bytes:args[0].bytes});
 return card;
}
const momentPictureSlot=createMomentPictureBudget(highlights.pictureGapMs);
const reserveMomentPicture=highlights.enabled?()=>momentPictureSlot(roomId):undefined;
const programmeStillCapture=createProgrammeStillCapture({pacing:highlights.enabled?momentStillPacing(highlights.pictureGapMs,highlights.routinePictures):RICHER_STILL_PACING,
 reservePicture:reserveMomentPicture,publish:publishProgrammePhoto,
 current:()=>matchCurrent()&&storyOwnerCurrent()&&moments.active&&$<HTMLInputElement>('clip-still-opt-in').checked,
 busy:()=>moments.inspect().publishing||clips.busy,
 advertising:programmeAdActive,overlapsAdvertising:programmeAdOverlaps,
 programmeContext:(frameMonoMs,source)=>{
  if(source!==transcriptSource||source.signal.aborted)return;
  const football=footballEventProfile();
  const listing=programmeListing.active();
  const samples=football&&$<HTMLInputElement>('screen-reading-opt-in').checked?screenReading.recentPhotoScores():[];
  const since=Math.max(source.startedAt,programmeStillContextSince);
  const reading=programmeStillScoreAt(samples,frameMonoMs,since);
  const priorTeams=programmeStillTeamsAt(samples,frameMonoMs,since);
  return {football,title:listing?.title,teams:listing?.teams,
   fixtureNote:football&&!listing?$<HTMLInputElement>('moments-source-note').value:undefined,...reading,...priorTeams};
 },
});
function setAutomaticPictures(enabled:boolean){
 const automatic=enabled&&feedGrid.autoPictures();
 pictures.enableAuto(automatic);
 programmePictures.enableAuto(automatic);
}
const stills=createClipStillRoom(card=>{clips.persistPost(card.clipId);renderClips()});
const audioAssets=createClipAudioAssets(card=>{clips.persistPost(card.clipId);if(timeline.addAudio(card))timelineView.announce('audio')});

const allImages=()=>clipOwners.filterAssets(stills.list());
const allAudio=()=>clipOwners.filterAssets(audioAssets.list());
const imageHas=(id:string)=>!clipOwner(stillParentId(id))?false:stills.has(id);
const imageAvailable=(id:string)=>!clipOwner(stillParentId(id))?0:stills.available(id);
const audioHas=(id:string)=>!clipOwner(id)?false:(audioAssets.has(id)||audioAssets.hasLocal(id));
const audioAvailable=(id:string)=>!clipOwner(id)?0:audioAssets.available(id);
const imageDownload=(id:string,signal:AbortSignal,localOnly=false)=>!clipOwner(stillParentId(id))?Promise.reject(Error('Clip unavailable')):stills.download(id,signal,localOnly);
const audioDownload=(id:string,signal:AbortSignal,localOnly=false)=>!clipOwner(id)?Promise.reject(Error('Clip unavailable')):audioAssets.download(id,signal,localOnly);
const socialAudioPreparation=createSocialAudioPreparation({cards:allAudio,current:()=>!!role&&roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN,has:audioHas,available:audioAvailable,busy:()=>audioPlayer.busy,holdRemoteAutomatic:holdAutomaticFeedTransfers,download:(id,signal)=>audioDownload(id,signal),delivery:()=>roomDelivery.current,changed:()=>queueMicrotask(()=>renderClips())});
function clipAudioSourceStatus(text:string){const el=$('clip-audio-source-status');if(el)el.textContent=text}
const pictures=createClipPictureViewer({delivery:()=>roomDelivery.current,cards:allImages,has:imageHas,available:imageAvailable,download:imageDownload,current:()=>!!role&&roomProfile===CHAT_ROOM_PROFILE,holdRemoteAutomatic:holdAutomaticFeedTransfers,status:text=>{$('clip-picture-status').textContent=text},changed:()=>renderClips()});
function clipStillStatus(text:string){const e=$('clip-still-status');if(e)e.textContent=text}
const clipCaptions=createClipCaptionRoom(entry=>{clips.persistPost(entry.clipId);renderTimeline()},entry=>{clips.persistPost(entry.clipId);renderTimeline()});
function clipCaptionStatus(text:string){const e=$('clip-caption-status');if(e)e.textContent=text}
async function publishClip(caption:string,objects:MediaInput[],duration:number,signal:AbortSignal,current:()=>boolean=()=>true,context?:ClipLocalContext){
 await qualifyClipDecode(objects,signal);
 if(signal.aborted||!current())throw Error('Sharing permission is no longer current');
 const speechSource=transcriptSource, owner=storyOwner;
 const provenance=context?.event?localEventProvenance.begin({roomId,sourceKey},context.event):undefined;
 const card=await clips.publish(caption,objects,duration,signal,current,context?.scoreCaption?.(),context?.captionCommitted);
 if(card){
  programmeStillCapture.noteClip();
  if(provenance?.commit(card))renderTimeline();
  const focus=captureClipFocus(context,card.durationMs);
  clipStillController.enqueue(card,focus);
  const hasClipSound=!context?.pictureOnly;
  if(hasClipSound&&speechSource&&speechSource===transcriptSource&&!speechSource.signal.aborted){
   for(const id of pendingSpeechCaptions.keys())if(!clips.list().some(c=>c.clipId===id))pendingSpeechCaptions.delete(id);
   if(pendingSpeechCaptions.size<128)pendingSpeechCaptions.set(card.clipId,{source:speechSource,focus});
  }
  if(hasClipSound&&cameraSafeSpeechSource(speechSource))clipCaptionController.enqueue(card,focus);
  if(hasClipSound)audioController.enqueue(card);
  syncHostRenditionPressure();renditionController.enqueue(card);
  // The signed clip owns its position even if another score is read while the position is signed.
  const positionCurrent=context?.positionCurrent?()=>storyOwnerCurrent(owner)&&context.positionCurrent!():current;
  const clock=context?.recordingId&&recordingClocks.get(context.recordingId);if(context?.recordingId&&clock&&positionCurrent()&&!signal.aborted){const uncertainty=Math.min(10000,Math.max(1,Math.ceil((clock.originLatestMonoMs-clock.originEarliestMonoMs)/2)+1000));void programmePositions.publish('clip',card.clipId,{recordingId:context.recordingId,startMs:Math.round(context.sourceStartMs),endMs:Math.round(context.sourceEndMs),precision:'estimated',uncertaintyMs:uncertainty},signal,positionCurrent).catch(()=>{})}
 }
 return card;
}
// Test mode only: lets signed fixture transcripts reach the Editor without capture or speech recognition.
let fixtureEditor=false;
const signedFixture=createSignedFixtureSeam({
 allowed:()=>!!config?.testMode&&role==='host'&&roomProfile===CHAT_ROOM_PROFILE&&matchCurrent()&&chatReady.size>0,
 session:()=>session,clip:id=>clips.list().find(card=>card.clipId===id),transcript:id=>transcripts.list().find(entry=>entry.id===id),
 publishTranscript:(text,start,end,current)=>transcripts.publish(text,start,end,current),
 publishPosition:(kind,id,input,current)=>programmePositions.publish(kind,id,input,controller.signal,current),
});
async function publishFixtureProgrammeStill(input:import('./programme-still-contract').ProgrammeStillInput){
 if(!config.testMode||role!=='host'||roomProfile!==CHAT_ROOM_PROFILE)throw Error('Photo fixture unavailable');
 return publishProgrammePhoto({...input,bytes:new Uint8Array(input.bytes)},controller.signal,()=>config.testMode&&role==='host'&&!controller.signal.aborted);
}
function publishFixtureCommentary(result:import('./commentary-contract').EditorPost){
 if(!config.testMode||!matchCurrent())throw Error('Editor fixture unavailable');
 const generation=session;
 return commentary.publish(result,transcripts.list(),()=>generation===session&&matchCurrent());
}
function publishFixtureMatch(score:import('./match-contract').MatchScore){
 if(!config.testMode||role!=='host'||roomProfile!==CHAT_ROOM_PROFILE)throw Error('Score fixture unavailable');
 return matchRoom.publishScore(score);
}
async function publishFixtureClip(objects:MediaInput[],durationMs:number,caption='Generated codec fixture'){
 if(!config.testMode||roomProfile!==CHAT_ROOM_PROFILE)throw Error('Generated fixture publication is unavailable');
 const generation=session;

 const card=await publishClip(caption,objects,durationMs,controller.signal,()=>generation===session&&matchCurrent());
 try{const n=signedFixture.beginClip();if(n===generation)signedFixture.rememberClip(card,n)}catch{}
 return card;
}
/** Generated assets use the same host signer and peer publication as captured assets. */
async function publishFixtureAsset(id:string,kind:'audio'|'image',input:{bytes:Uint8Array;durationMs?:number;width?:number;height?:number;atMs?:number;extra?:boolean;isExtra?:boolean}){
 if(!config.testMode||roomProfile!==CHAT_ROOM_PROFILE||!(input.bytes instanceof Uint8Array))throw Error('Generated fixture publication is unavailable');
 const generation=session;
 const current=()=>generation===session&&matchCurrent();
 const card=clips.card(id);
 if(!card||!current())throw Error('Fixture parent unavailable');
 if(kind==='audio'&&Number.isSafeInteger(input.durationMs))return audioAssets.publish(card,{bytes:input.bytes,durationMs:input.durationMs!},controller.signal,current);
 if(kind==='image'&&Number.isSafeInteger(input.width)&&Number.isSafeInteger(input.height)&&Number.isSafeInteger(input.atMs)){
  const still={bytes:input.bytes,width:input.width!,height:input.height!,atMs:input.atMs!};
  return stills.publish(card,still,controller.signal,current,!!(input.extra||input.isExtra));
 }
 throw Error('Invalid fixture asset');
}

function commentaryStatus(text:string){const e=$('commentary-status');if(e)e.textContent=text}
// The pinned summary stays closed until opened, so its arrival and growth do not move the feed.
let storySoFarSignature='';
function clearPinnedPicture(target:HTMLElement){
 const live=document.getElementById('room-live-player');
 if(!live||live.hidden)return;
 const panel=live.getBoundingClientRect(),card=target.getBoundingClientRect();
 if(panel.right>card.left&&panel.left<card.right&&panel.bottom>card.top&&panel.top<card.bottom){
  window.scrollBy({top:card.top-panel.bottom-8,behavior:'instant'});
 }
}
// Tabbing back through Match clips must not leave the focused button
// hidden under a playing picture, including the compact replay controls.
document.getElementById('story-so-far')?.addEventListener('focusin',event=>{
 const target=event.target;
 if(target instanceof HTMLElement&&target.matches('summary:focus-visible,button:focus-visible'))clearPinnedPicture(target);
});
function renderStorySoFar(pageRows:readonly import('./room-timeline').TimelineItem[]){
 const root=document.getElementById('story-so-far'),list=document.getElementById('story-so-far-list'),summary=document.getElementById('story-so-far-summary');
 if(!root||!list||!summary||typeof list.replaceChildren!=='function')return;
 const lines=storySoFar(commentary.list().filter(entry=>!isReportPlaceholder(entry)&&(transcriptPostsWanted()||reportingCommentary(entry))),commentary.proofState,6,true);
 // Keep video suggestions distinct from the Editor's account. Link only to
 // current feed cards with a copy here or an offer to fetch. Selecting a line
 // reveals the card and leaves the viewer in control of playback.
 const videos=pageRows.flatMap(row=>{
  if(row.type!=='clip')return [];
  const {clipId,caption,issuedAtMs}=row.value;
  const label=matchClipLabel(caption);
  if(!label||!timelineView.directorTarget(row.key))return [];
  const saved=keptPage?.videoState?.(row.key);
  if(!hasPlayableClip(clipId)&&!availablePlayableClip(clipId)&&!saved?.local&&!saved?.available)return [];
  return [{id:row.key,issuedAtMs,goal:goalClipCandidate(caption),label}];
 }).sort((a,b)=>Number(b.goal)-Number(a.goal)||b.issuedAtMs-a.issuedAtMs).slice(0,6).sort((a,b)=>a.issuedAtMs-b.issuedAtMs);
 const signature=JSON.stringify([lines,videos]);if(signature===storySoFarSignature)return;
 storySoFarSignature=signature;
 const items=[
  ...lines.map(line=>({id:line.id,clip:false,label:line.kind==='correction'&&!/^correction\b/i.test(line.headline)?'Correction · '+line.headline:line.headline})),
  ...videos.map(video=>({id:video.id,clip:true,label:video.label+' · Video shared at '+sharedClipTime(video.issuedAtMs)})),
 ];
 root.hidden=!items.length;
 const help=document.getElementById('match-clip-help');
 if(help)help.hidden=!videos.length;
 summary.textContent=[lines.length?'Key moments so far ('+lines.length+')':'',videos.length?'Match clips ('+videos.length+')':''].filter(Boolean).join(' · ');
 const focused=list.contains(document.activeElement)?(document.activeElement as HTMLElement).dataset.momentId:undefined;
 list.replaceChildren(...items.map(line=>{
  const item=document.createElement('li');
  const button=document.createElement('button');
  button.type='button';button.dataset.momentId=line.id;
  button.textContent=line.label;
  button.onclick=()=>{
   const original=line.clip?timelineView.directorTarget(line.id):timelineView.storyTarget(line.id);
   if(!original)return;
   const shown=feedGrid.revealElement(original);
   const target=line.clip?shown:original;
   if(!target)return;
   if(target.dataset.heldCopy==='true'){const details=target.querySelector('details');if(details)details.open=true}
   target.tabIndex=-1;
   target.scrollIntoView({block:'center'});
   if(line.clip){
    // On a phone the pinned live picture can cover a centred card's title.
    // Move only on this deliberate selection, leaving live playback alone.
    clearPinnedPicture(target);
   }
   target.focus({preventScroll:true});
  };
  item.append(button);
  return item;
 }));
 if(focused){
  const previous=Array.from(list.querySelectorAll('button')).find(button=>button.dataset.momentId===focused);
  (previous??(root.hidden?document.getElementById('room-timeline'):summary))?.focus({preventScroll:true});
 }
}
let replayPending=false;
const replays=createClipReplayRoom(cue=>{if(timeline.addReplay(cue))timelineView.announce('replay');renderClips()});
async function shareReplay(id:string){const generation=session;if(!matchCurrent()||replayPending||!clips.hasPlayable(id)&&!clips.availablePlayable(id))return;replayPending=true;clipNotice('Preparing an earlier highlight…');renderClips();try{const cue=await replays.publish(id,()=>generation===session&&matchCurrent());if(cue&&generation===session)clipNotice('Earlier highlight added to the story. Automatic highlights viewers can watch it again.')}catch{if(generation===session)clipNotice('Could not show that highlight again. Wait thirty seconds between replays and check a participant still has it.')}finally{if(generation===session){replayPending=false;renderClips()}}}
let putEarlyDescription:(card:import('./clip-contract').ClipCard)=>void=()=>{};
const clips=createClipRoom((card,via)=>{if(via)void hydrateSavedAudio();if(via)window.dispatchEvent(new CustomEvent('same-end-description-accepted',{detail:{source:via,at:performance.now(),clipId:card.clipId}}));putEarlyDescription(card);if(timeline.addClip(card))timelineView.announce('clip');for(const peer of chatReady)if(role==='host'||peers.get(peer)?.role==='host')replays.ready(peer);for(const peer of chatReady){clipCaptions.request(peer,card.clipId);stills.request(peer,card.clipId);audioAssets.ready(peer)}});
// Report a sustained send delay. Individual queue drops stay in diagnostics and on the affected post.
const reachNotice=createReachNotice({now:()=>performance.now(),show:words=>{const line=$('room-reach');line.textContent=words;line.hidden=!words}});
let transferQueueFailure:string|null=null;
// Bounded test-mode evidence only: no peer identifiers, payloads or playback policy.
const mediaQueueExpirations:Record<string,number>={};
function recordMediaQueueExpiry(raw:string){
 if(!config.testMode)return;
 try{const type=JSON.parse(raw)?.type;if(['live-audio-hello','live-audio-rendition-subscribe','live-audio-head','live-audio-rendition-head','clip-rendition-hello','clip-rendition-ack','live-audio-signal','live-audio-reset','live-audio-reset-request'].includes(type))mediaQueueExpirations[type]=Math.min(1000000,(mediaQueueExpirations[type]??0)+1)}catch{/* Diagnostics cannot interrupt recovery. */}
}

function testMediaRecoverySnapshot(){
 const info=liveAudioRoom?.inspectTransfer();
 const count=(key:string)=>{const value=info?.counters?.[key];return typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null};
 return {validExpiredByType:{...mediaQueueExpirations},queue:{...roomMessages.inspect(),lastFailure:transferQueueFailure},audio:{
  connections:(info?.peers??[]).slice(0,8).map(peer=>({state:['new','connecting','connected','disconnected','failed','closed'].includes(peer.state)?peer.state:'unknown',initiator:/^[A-Za-z0-9_-]{16}$/.test(selfId)?selfId<peer.id:null})),
  pcCreated:count('pcCreated'),activePC:count('activePC'),offers:count('offers'),bytesSent:count('bytesSent'),bytesReceived:count('bytesReceived'),objectsVerified:count('objectsVerified')
 }};
}
const roomMessages=createRoomMessageBudget((id,raw)=>activeEngine()?.sendChat(id,raw)??false,()=>performance.now(),{onDiscardedText:(peer,id)=>feed.markNotSent(peer,id),onExpired:(peer,raw)=>{recordMediaQueueExpiry(raw);liveAudioRoom?.queueExpired(peer,raw);clips.queueExpired(peer,raw);},onFailure:reason=>{transferQueueFailure=reason},onAttempt:reachNotice.attempt,valid:(id,raw)=>{if(leaving||!chatReady.has(id)||!peers.has(id)||ws?.readyState!==WebSocket.OPEN)return false;try{const m=JSON.parse(raw);if(m.type==='kept-page-add/1')return keptPage?.canSendContribution(id,m)??false;if(m.type==='room-writing-history/1')return writingHistory?.canSend(id,m)??false;if(typeof m.type==='string'&&(m.type==='member-post/1'||m.type.startsWith('member-history-')))return memberHistory?.canSend(raw)??false;if(m.type==='clip-audio-transcript'||m.type==='clip-audio-passages/1')return clipCaptions.canSend(id,raw);if(typeof m.type==='string'&&m.type.startsWith('live-audio-'))return liveAudioRoom?.canSend(id,raw)??false;if(m.type==='ai-commentary'||m.type==='commentary-snapshot/1'||m.type==='commentary-proof/1'||m.type==='commentary-part/1')return commentary.canSend(raw);if(m.type==='programme-position')return programmePositions.canSend(raw);if(typeof m.type==='string'&&(m.type.startsWith('clip-audio-asset-')||m.type.startsWith('clip-audio-fragment-')))return audioAssets.canSend(id,raw);if(typeof m.type==='string'&&m.type.startsWith('clip-replay'))return replays.canSend(id,raw);if(typeof m.type==='string'&&m.type.startsWith('programme-still-'))return programmeStills.canSend(id,raw);if(typeof m.type==='string'&&m.type.startsWith('clip-still-'))return stills.canSend(id,raw);if(m.type==='ai-clip-caption'||typeof m.type==='string'&&m.type.startsWith('clip-caption-'))return clipCaptions.canSend?.(id,raw)??false;if(['clip-card','clip-have','clip-fragments','clip-withdraw','clip-hello','clip-rendition-hello','clip-rendition-ack','clip-rendition-card','clip-rendition-have','clip-rendition-withdraw'].includes(m.type))return clips.canSend?.(id,raw)??false;return m.type!=='match-update'||matchRoom.isCurrent(m.id,m.signature)}catch{return false}}});
let writingHistory:ReturnType<typeof createRoomWritingHistory>|undefined;
let memberHistory:ReturnType<typeof createMemberHistory>|undefined,memberHistorySelected:string|undefined,memberStorageEpoch=0;
let memberHydrateFailed=false;const liveMemberEntries=new WeakSet<object>();
const memberWrites=createMemberPostWrites(()=>storageController.external('Could not save some member posts on this device. They remain in this page.',true));
function flushMembers(){const store=clips.viewingStore(),until=viewingRoomUntil;if(!store||!until||!localSocialPlaybackCurrent()||!storagePreference.desired)return Promise.resolve();return memberWrites.flush(store,until,()=>clips.viewingStore()===store&&viewingRoomUntil===until&&localSocialPlaybackCurrent()&&storagePreference.desired)}
const feed=createRoomFeed((id,raw)=>roomMessages.send(id,raw),()=>renderFeed(),()=>Date.now(),entry=>{if(entry.own&&entry.editor!=='question')person.used(entry.name);liveMemberEntries.add(entry);if(storagePreference.desired&&localSocialPlaybackCurrent()){memberWrites.add(entry);void flushMembers()}if(!entry.parent&&timeline.addText(entry))timelineView.announce('text')});
feed.requireName();
async function hydrateMembers(){const store=clips.viewingStore(),until=viewingRoomUntil,epoch=memberStorageEpoch;if(!store||!until)return;const current=()=>clips.viewingStore()===store&&viewingRoomUntil===until&&memberStorageEpoch===epoch&&localSocialPlaybackCurrent()&&storagePreference.desired;try{const entries=await store.memberPosts(until);if(!current())return;const h=memberHistory;if(h){const saved=await store.signedMembers(until);if(!current()||memberHistory!==h)return;for(const raw of saved)h.restore(raw);const pins=await store.signedMemberPins(until);if(!current()||memberHistory!==h)return;for(const ref of pins)h.pin(ref,false,false);h.notifyRestored(current);for(const ref of h.pins()){if(!current()||memberHistory!==h)return;await store.pinSignedMember(ref,until)}for(const raw of h.retained()){if(!current()||memberHistory!==h)return;await store.saveSignedMember(raw,until);}if(!current()||memberHistory!==h)return;}feed.restore(entries,restored=>{for(const entry of restored)if(!entry.parent)timeline.restoreText(entry)});for(const entry of feed.entries)if(liveMemberEntries.has(entry))memberWrites.add(entry);memberHydrateFailed=false;await flushMembers()}catch{if(current()){memberHydrateFailed=true;storageController.external('Could not restore member posts on this device. New messages remain in this page.',true)}}}
function canSendEditorAnswer(parent:import('./room-feed').ParentRef) {
 return role==='viewer'&&config?.commentary?.reports===1&&memberHistory?.isReady()===true&&parent.kind==='text'&&
  typeof parent.author==='string'&&chatReady.has(parent.author)&&peers.get(parent.author)?.role==='host'&&
  feed.entries.some(entry=>entry.id===parent.id&&entry.author===parent.author&&isEditorQuestion(entry));
}
timelineView.setReplies({
 entries:()=>keptPage?feed.entries.filter(keptPage.visibleReply):feed.entries,
 beforePost:()=>nicknameNeeded()?personCopy.needed:'',
 send:(parent,text)=>!!role&&feed.send(person.postingAs(),text,[...chatReady].filter(id=>peers.has(id)),role,parent,selfId),
 canSendEditorAnswer,
 sendEditorAnswer:(parent,text)=>{
  const answer=cleanAnswer(text);
  if(!answer||!canSendEditorAnswer(parent))return false;
  return feed.send(person.postingAs(),answer,[...chatReady].filter(id=>peers.has(id)),'viewer',parent,selfId,'answer');
 },
 saveDraft:(parent,binding,_parentExpiry,text)=>{
  if(!role||!binding||!localSocialPlaybackCurrent()||!storagePreference.desired||!durableViewing)return false;
  // Keep the member's own words until room expiry even when the original post leaves.
  return durableViewing.setReplyDraft(parent,role+':'+binding,viewingRoomUntil,text);
 }
});
const matchRoom=createMatchRoom(entry=>{if(entry.kind==='score')scoreReceipt={signature:entry.signature,at:performance.now()};timeline.addMatch(entry)},persistRoomText);
let matchPending=false,matchNotice='',lastStoryState='';
let matchContextView:ReturnType<typeof createMatchContextView>|undefined;
function ensureMatchView(){return matchContextView??=createMatchContextView($('match-context'),{onEditorial:value=>void shareMatch(()=>matchRoom.publishEditorial(value,matchCurrent))})}

function matchCurrent(){return role==='host'&&roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN}
async function shareMatch(publish:()=>Promise<unknown>){const generation=session;if(!matchCurrent()||matchPending)return;matchPending=true;matchNotice='';renderMatch();try{await publish()}catch{if(generation===session)matchNotice='Could not share the update. Check your entries and connection; the room limit may be reached.'}finally{if(generation===session){matchPending=false;renderMatch()}}}
function renderMatch(){const inRoom=!!role&&roomProfile===CHAT_ROOM_PROFILE,score=inRoom?matchRoom.score():null,visible=inRoom&&(role==='host'||!!score?.score||matchRoom.list().some(entry=>entry.kind==='editorial'));$('match-panel').classList.toggle('hidden',!visible);if(!visible)return;const connected=ws?.readyState===WebSocket.OPEN&&(role==='host'||[...chatReady].some(id=>peers.get(id)?.role==='host'));ensureMatchView().render({host:role==='host',latest:matchRoom.score(),connected,pending:matchPending});$<HTMLButtonElement>('match-refresh').disabled=!visible||!connected;$('match-status').textContent=matchNotice||(connected?'Sharer notes appear in the room feed. Earlier sharer-reported scores may be out of date.':'Waiting for the sharer. Retained notes and earlier scores may be out of date.')}
$('match-refresh').onclick=()=>{matchNotice='';for(const id of chatReady)if(role==='host'||peers.get(id)?.role==='host')matchRoom.ready(id)};
let lastVideoPresentation:ReturnType<typeof videoSelection>|undefined,lastAudioPresentation:{clipId:string}|undefined;
function videoSelection(){return viewer.playbackSelection}
function browsingRoomHome(){return !!document.getElementById('room-home-dialog')?.hasAttribute?.('open')}
function renderTimeline(){
 directorScroll.layout(writeTimeline);
}
function writeTimeline(){
 renderMatch();
 commentary.observeCurrentTranscripts();
 commentaryController.observe();
 reportDesk.observe();
 const images=allImages(),audioAssets=allAudio();
 for(const image of images)timeline.addImage(image);
 for(const asset of audioAssets)timeline.addAudio(asset);
 const rows=timeline.reconcile(feed.entries.filter(entry=>!entry.parent),allClips(),transcripts.list(),
  commentary.list(),matchRoom.list(),replays.list(),images,audioAssets,programmeStills.list());
 const disk=joinedRoom&&viewingRoomUntil&&storagePreference.desired&&localSocialPlaybackCurrent()?clips.viewingStore():undefined;
 savedFeedOrder.attach(disk?.feedOrder?disk:undefined,disk?viewingRoomUntil:0);
 const ordered=savedFeedOrder.apply(rows,id=>clips.firstReceivedAt(id),entry=>roomTextReceipts.get(entry),false);
 const active=document.activeElement;
 const focusedTranscript=active&&active!==document.body&&ordered.find(row=>row.type==='transcript'&&timelineView.directorTarget(row.key)?.contains(active))?.key;
 const assembled=historicalPassages.assemble(orderRoomHistory(ordered,writingPosition),historicalPosition,focusedTranscript||undefined);
 savedFeedOrder.record(assembled);
 const pageRows=keptPage?.record(assembled,feed.entries)??assembled;
 timelineView.render(pageRows,true,writingPosition,keptPage?.layout);
 chatPanel.render(keptPage?.chatEntries(feed.entries)??feed.entries,role?peers.size+1:0);
 {const wait=nextReportPlaceCheck(commentary.list());if(reportPlaceTimer)clearTimeout(reportPlaceTimer);reportPlaceTimer=wait===undefined?undefined:setTimeout(()=>{reportPlaceTimer=undefined;renderTimeline()},Math.max(250,wait))}
 selectedMediaShare?.sourceChanged();
 renderStorySoFar(pageRows);catchUp.sync();const savedSelection=durableViewing?.snapshot().selected;if(savedSelection&&allClips().some(c=>c.clipId===savedSelection.post&&c.manifest.sha256===savedSelection.asset&&c.expiresAtMs===savedSelection.expires))timelineView.selectDurablePost(savedSelection.post);renderClipContext();
 const video=viewer.playbackSelection,audio=audioPlayer.selection,finished=programme.state.selection;if(video)lastVideoPresentation=video;if(audio)lastAudioPresentation=audio;
 const retainedVideo=finished?.kind==='video'&&finished.finished&&lastVideoPresentation?.clipId===finished.id?lastVideoPresentation:undefined;
 const retainedAudio=finished?.kind==='audio'&&finished.finished&&lastAudioPresentation?.clipId===finished.id?lastAudioPresentation:undefined;
 if(viewer.pausedPreviewPost)clipStage.reading();
 timelineView.layoutMedia(()=>{clipStage.update(video??retainedVideo);audioStage.update(audio??retainedAudio);refreshMountedWatchStatus()});
 const videoPresentation=video??retainedVideo,audioPresentation=audio??retainedAudio;
 const videoTarget=videoPresentation&&timelineView.mediaTarget(videoPresentation),audioTarget=audioPresentation&&timelineView.audioMediaTarget(audioPresentation.clipId);
 if(videoTarget){
  videoTarget.classList.toggle('card-media-active',!!video);
  if(viewer.pausedPreviewPost===videoPresentation?.clipId){
   videoTarget.dataset.pausedPreview='';$('stream-playing-jump').hidden=true;
  }else delete videoTarget.dataset.pausedPreview;
 }
 tryDurableAnchor();
 if(audioTarget)audioTarget.classList.toggle('card-media-active',!!audio);
 renderStreamControls();director.revalidate();if(readingVideoFocus)updateVideoFocus();
 renderUsableProgrammeOrientation();
}

let lastClipCount=0,storageDeleting=false,storageRetry=false;
let storageMessage='Temporary browser copies are off. Clips use memory only.',storageClipMessage=storageMessage;
function replyDraftsForRole(drafts:readonly import('./durable-viewing-state').ReplyDraft[]){
 const prefix=role+':';return drafts.filter(d=>d.binding.startsWith(prefix)).map(d=>({...d,binding:d.binding.slice(prefix.length)}));
}
function beginDurableViewing(until:number,keepComposer=false){
 if(durableViewing&&durableUntil===until)return;releaseDurableOpening();durableViewing?.close();durableUntil=until;durableAnchorTouched=timelineView.hasSharedPost()&&!timelineView.canMoveSharedPost();finishReadingRestore();
 const reportUnsaved=(drafts:readonly import('./durable-viewing-state').ReplyDraft[])=>{if(d===durableViewing&&localSocialPlaybackCurrent())timelineView.markUnsavedReplyDrafts(replyDraftsForRole(drafts))};
 const d=createDurableViewing({viewing:async()=>{const store=clips.viewingStore();if(!store)throw Error('Storage unavailable');return store.viewing()},saveViewing:async (...args)=>{const store=clips.viewingStore();if(!store)throw Error('Storage unavailable');return store.saveViewing(...args)}},until,{replyDraftsRejected:reportUnsaved,replyDraftWritesFailed:reportUnsaved,failed:reason=>{if(d===durableViewing&&storagePreference.desired){viewingStorageFailure=reason==='position-capacity'?'The playback bookmark queue is full. Use Retry, then repeat the playback action to save its position.':viewingStorageFailure||'Could not save viewing position or draft on this device. Changes remain in this page. Try again when storage is available.';storageController.external(viewingStorageFailure,true)}},changed:(state,fields)=>{
  if(d!==durableViewing||!localSocialPlaybackCurrent())return;
  if(fields.includes('positions')){viewer.restorePosition();audioPlayer.restorePosition()}
  if(fields.includes('replyDrafts'))timelineView.restoreReplyDrafts(replyDraftsForRole(state.replyDrafts));
  if(fields.includes('draft'))$<HTMLInputElement>('chat-text').value=state.draft;
  if(fields.includes('muted')){
   streamSoundEnabled=!state.muted;
   syncProgrammeOutputMute();renderStreamControls();
  }
  if(fields.includes('selected')&&state.selected&&allClips().some(c=>c.clipId===state.selected!.post&&c.manifest.sha256===state.selected!.asset&&c.expiresAtMs===state.selected!.expires))timelineView.selectDurablePost(state.selected.post);
  if(fields.includes('anchor')&&!durableAnchorTouched){pendingDurableAnchor=state.anchor;tryDurableAnchor()}
 }});durableViewing=d;
 if(keepComposer){
  // A new transport grant must not overwrite the draft with the empty state of the new day.
  d.update('draft',$<HTMLInputElement>('chat-text').value);d.update('muted',!streamSoundEnabled);
 }
 if(storagePreference.desired)startDurableOpening();
}
function tryDurableAnchor(finalAttempt=false){
 const anchor=pendingDurableAnchor;if(!anchor||durableAnchorTouched||!localSocialPlaybackCurrent())return;
 if(timelineView.hasMatchedSharedPost()){finishReadingRestore();return}
 if(timelineView.waitingForSharedPost())return;
 if(anchor.expires<=Date.now()){finishReadingRestore();return}
 let waitForFrame=false,keepVisible=true;
 if(anchor.pausedVideo&&!finalAttempt){
  const card=clipOwner(anchor.post)?.card,scope=durableViewing,hash=anchor.pausedVideo;
  const status=viewer.pausedPreviewStatus;
  const previous=status?.postId===anchor.post&&status.assetHash===hash?status.state:undefined;
  if(card?.manifest.sha256===anchor.asset&&card.expiresAtMs===anchor.expires&&hasPlayableClip(anchor.post)&&
     (!previous||previous==='busy')){
   const cancel=viewer.restorePausedLocal(anchor.post,hash,()=>scope===durableViewing&&
    (viewer.pausedPreviewPost===anchor.post||pendingDurableAnchor===anchor&&!durableAnchorTouched));
   cancelPendingFrameRead=()=>{if(viewer.pausedPreviewStatus?.state==='reading')cancel()};
  }
  const attempt=viewer.pausedPreviewStatus;
  const fallback=attempt?.postId===anchor.post&&attempt.assetHash===hash&&
   (attempt.state==='failed'||attempt.state==='unavailable');
  keepVisible=viewer.pausedPreviewPost!==anchor.post;
  waitForFrame=!fallback&&(keepVisible||!viewer.canPresent(anchor.post));
 }
 const placed=timelineView.restoreDurableAnchor(anchor.post,anchor.asset,anchor.offset,anchor.detailsOpen,keepVisible);
 if(placed&&!waitForFrame||finalAttempt){
  if(placed!==undefined)timelineView.blockSharedPostScroll();
  finishReadingRestore();
 }else if(placed!==undefined&&readingRestoreTimer===undefined){
  // Start the window when the signed row first exists, even on a late join.
  // A failed or evicted asset cannot keep repositioning a reader indefinitely.
  readingRestoreTimer=setTimeout(()=>{if(pendingDurableAnchor===anchor)tryDurableAnchor(true)},10000);
 }
}
function saveDurableAnchor(){
 if(!durableViewing||!durableAnchorTouched&&(!durableViewing.hydrated||pendingDurableAnchor))return;
 const anchor=timelineView.durableAnchor();
 if(!anchor){if(durableAnchorTouched)durableViewing.update('anchor',null);return}
 const ownsFrame=viewer.playbackSelection?.clipId===anchor.post&&clipVideo.paused&&
  !clipVideo.ended&&clipVideo.readyState>=2&&timelineView.mediaTarget({clipId:anchor.post})?.contains(clipVideo);
 const pausedVideo=ownsFrame?viewer.selectedVideoManifest(anchor.post):undefined;
 durableViewing.update('anchor',{...anchor,...(pausedVideo?{pausedVideo}:{}),
  expires:Math.min(anchor.expires??viewingRoomUntil,viewingRoomUntil)});
}
const showChatRoomLeft=limitPost($<HTMLInputElement>('chat-text'),$('chat-count'));
$<HTMLInputElement>('chat-text').addEventListener('input',event=>{durableViewing?.update('draft',(event.target as HTMLInputElement).value.slice(0,4000))});
$('chat-name').addEventListener('input',()=>{
 if(person.postingAs()&&$('chat-name').getAttribute('aria-invalid')==='true'){
  $('chat-name').removeAttribute('aria-invalid');
  if($('composer-status').textContent===personCopy.needed)composerNotice('');
 }
});
for(const event of ['wheel','touchstart','pointerdown','keydown'] as const)document.addEventListener(event,input=>{if(input.isTrusted){durableAnchorTouched=true;finishReadingRestore()}},{capture:true,passive:true});
window.addEventListener('scroll',event=>{if(event.isTrusted&&timelineView.hasSharedPost()){const owned=event.target===document||event.target===window?directorScroll.ownsWindow():event.target===$('room-timeline')&&directorScroll.ownsElement();if(!owned){sharedPostInteractionVersion++;durableAnchorTouched=true;finishReadingRestore()}}if(durableAnchorTouched)saveDurableAnchor()},{passive:true,capture:true});
for(const event of ['loadeddata','canplay','resize','seeked'])clipVideo.addEventListener(event,()=>{
 if(pendingDurableAnchor)requestAnimationFrame(()=>tryDurableAnchor());
});
document.addEventListener('visibilitychange', () => {
 if (document.hidden) { saveDurableAnchor(); void durableViewing?.flush(); }
 else if (document.visibilityState === 'visible') cleanUpExpiredClips();
});
let audioStorageFailed=false;
let stillStorageFailed=false;

function persistSavedAudio(parent:import('./clip-contract').ClipCard,card:import('./clip-audio-asset-contract').ClipAudioAssetCard,bytes:Uint8Array){
 const store=clips.viewingStore();if(!store||!storagePreference.desired||!localSocialPlaybackCurrent())return;
 void store.saveAudio(parent,card,bytes).catch(()=>{if(clips.viewingStore()===store&&storagePreference.desired){audioStorageFailed=true;storageController.external('Some audio could not be saved on this device. It remains available in this page.',true)}});
}
type PostStore = NonNullable<ReturnType<typeof clips.viewingStore>>;
const roomTextReceipts=new WeakMap<RoomTextEntry,number>();
const historyPositions=createWritingPositions();
function historicalPosition(entry:RoomTextEntry){return historyPositions.historical(entry)}
function writingPosition(entry:RoomTextEntry){return historyPositions.get(entry)??roomTextReceipts.get(entry)}
function recordHistoryPosition(entry:RoomTextEntry,time:number|null,fromHost=false){
 if(time===null||!Number.isSafeInteger(time)||time<viewingRoomUntil-ROOM_LIFETIME_MS-60000||
    time>Math.min(Date.now()+60000,viewingRoomUntil))return false;
 return historyPositions.observe(entry,time,fromHost?'host':'peer');
}
function retainedWriting(){return [...transcripts.list(),...commentary.list(),...matchRoom.storedUpdates()]}
function acceptHistoricalWriting(entry:WritingHistoryEntry,position:number|null,peer:string){
 if(entry.type==='member-post/1'){memberHistory?.restoreHistorical(entry);return}
 let restored:RoomTextEntry|undefined;
 switch(entry.type){
  case 'automatic-transcript':{
   const t=transcripts.restore(entry);if(!t)return;
   timeline.addTranscript(t,{historical:true});commentary.observe([t]);commentaryController.observeRestored([t]);restored=t;break;
  }
  case 'ai-commentary':{
   const e=commentary.restore(entry);if(!e)return;timeline.addCommentary(e);restored=e;break;
  }
  case 'match-update':{
   const m=matchRoom.restore(entry);if(!m)return;timeline.addMatch(m);restored=m;break;
  }
  default:return;
 }
 recordHistoryPosition(restored,position,peers.get(peer)?.role==='host');
 persistRoomText(restored);
 renderEditorEvidence();
}
let hydratedTextRoom:typeof joinedRoom, failedTextRoom:typeof joinedRoom;

function persistRoomText(entry:RoomTextEntry,fallback?:RoomTextCopy['fallback']){
 const receivedAt=Date.now();
 roomTextReceipts.set(entry,receivedAt);
 historyPositions.observe(entry,receivedAt,role==='host'?'host':'device');
 const hint=writingHistory?.hint(entry.signature);
 if(hint)recordHistoryPosition(entry,hint.time,hint.host);
 const store=clips.viewingStore(),room=joinedRoom,until=viewingRoomUntil;
 if(!store||!room||!storagePreference.desired||!localSocialPlaybackCurrent())return;
 void store.saveRoomText([{entry,receivedAt,positionAt:historyPositions.get(entry),fallback}],until).catch(()=>{
  if(clips.viewingStore()===store&&joinedRoom===room&&storagePreference.desired){
   failedTextRoom=room;
   storageController.external('Some room text could not be saved on this device.',true);
  }
 });
}

async function restoreRoomText(store:PostStore, room:NonNullable<typeof joinedRoom>, until:number){
 const generation=session,valid=()=>session===generation&&joinedRoom===room&&storagePreference.desired&&localSocialPlaybackCurrent();
 if(hydratedTextRoom===room||!valid())return;
 try{
  const copies=await store.savedRoomText(until);
  if(!valid())return;
  const sourceTranscripts=copies.filter((copy):copy is RoomTextCopy&{entry:TranscriptEntry}=>copy.entry.type==='automatic-transcript');
  const restoredTranscripts=sourceTranscripts.slice(-200).flatMap(({entry,receivedAt,positionAt})=>{
   const restored=transcripts.restore(entry);
   if(!restored)return [];
   if(receivedAt!==undefined){roomTextReceipts.set(restored,receivedAt);historyPositions.observe(restored,receivedAt,'device')}
   if(positionAt!==undefined)recordHistoryPosition(restored,positionAt);
   timeline.addTranscript(restored,{historical:positionAt!==undefined});
   return [restored];
  });
  // Restored proof can make earlier reports readable or stale. It is never a
  // fresh cue for transcription, recording, or an Editor request.
  commentary.observe(sourceTranscripts.map(copy=>copy.entry));
  commentaryController.observeRestored(restoredTranscripts);
  for(const {entry,receivedAt,positionAt,fallback} of copies){
   if(entry.type==='ai-commentary'){
    const restored=commentary.restore(entry,fallback);
    if(restored){
     if(receivedAt!==undefined){roomTextReceipts.set(restored,receivedAt);historyPositions.observe(restored,receivedAt,'device')}
     if(positionAt!==undefined)recordHistoryPosition(restored,positionAt);
     timeline.addCommentary(restored);
    }
   }else if(entry.type==='match-update'){
    const restored=matchRoom.restore(entry);
    if(restored){
     if(receivedAt!==undefined){roomTextReceipts.set(restored,receivedAt);historyPositions.observe(restored,receivedAt,'device')}
     if(positionAt!==undefined)recordHistoryPosition(restored,positionAt);
     timeline.addMatch(restored);
    }
   }
  }
  hydratedTextRoom=room;
  if(failedTextRoom===room)failedTextRoom=undefined;
  if(copies.length){renderEditorEvidence();for(const peer of chatReady)writingHistory?.available(peer)}
 }catch{
  if(valid())failedTextRoom=room;
 }
}

async function retainCurrentRoomText(){
 const store=clips.viewingStore(),room=joinedRoom,until=viewingRoomUntil;
 if(!store||!room||!storagePreference.desired||!localSocialPlaybackCurrent())return;
 await restoreRoomText(store,room,until);
 if(clips.viewingStore()!==store||joinedRoom!==room||!storagePreference.desired||!localSocialPlaybackCurrent())return;
 try{
  const entries=[...transcripts.list(),...commentary.list(),...matchRoom.storedUpdates()];
  await store.saveRoomText(entries.map(entry=>({
   entry,receivedAt:roomTextReceipts.get(entry),positionAt:historyPositions.get(entry),fallback:entry.type==='ai-commentary'?commentary.storedFallback(entry.id):undefined,
  })),until);
  if(joinedRoom===room&&hydratedTextRoom===room&&failedTextRoom===room)failedTextRoom=undefined;
 }catch{
  if(clips.viewingStore()===store&&joinedRoom===room&&storagePreference.desired)failedTextRoom=room;
 }
}
async function restoreReturningOwnerText(room:NonNullable<typeof joinedRoom>,until:number){
 if(!storagePreference.desired)return;
 let store:PostStore|undefined;
 try{
  store=await openSocialFeedDisk(room.roomId,room.sourceKey);
  await restoreRoomText(store,room,until);
 }catch{
  if(joinedRoom===room&&storagePreference.desired)failedTextRoom=room;
 }finally{store?.close()}
}
const failedAudioReads = new WeakSet<PostStore>();
const failedPictureReads = new WeakSet<PostStore>();

function savedMediaReadProblem() {
 const store = clips.viewingStore();
 if (!store || !storagePreference.desired) return '';
 const media = [failedAudioReads.has(store) && 'audio', failedPictureReads.has(store) && 'pictures'].filter(Boolean).join(' and ');
 return media ? `This device could not read its saved ${media}. Choose Retry temporary storage.` : '';
}
let audioHydration:{store:PostStore;room:typeof joinedRoom;generation:number;again:boolean;done:Promise<void>}|undefined;
let audioRestoreRender:(()=>void)|undefined;
function hydrateSavedAudio(){
 const store=clips.viewingStore(),room=joinedRoom,generation=session;
 if(!store||!room||!storagePreference.desired||!localSocialPlaybackCurrent())return Promise.resolve();
 if(audioHydration?.store===store&&audioHydration.room===room&&audioHydration.generation===generation){
  audioHydration.again=true;return audioHydration.done;
 }
 const valid=()=>clips.viewingStore()===store&&joinedRoom===room&&session===generation&&storagePreference.desired&&localSocialPlaybackCurrent();
 const flight={store,room,generation,again:false,done:Promise.resolve()};
 const candidate=(id:string,sourceKey:string)=>{
  if(sourceKey!==room.sourceKey)return;
  const parent=clips.card(id);if(!parent||parent.sourceKey!==sourceKey)return;
  const retained=audioAssets.retainedCopy(id);
  if(!retained)return 'disk' as const;
  if(!retained.seeded)return {parent,audio:retained.card,source:undefined};
 };
 let dirty=false;
 const mark=()=>{dirty=true};
 // Only synchronous mutations belonging to this restore join the batch. Input,
 // transfers and other room changes continue rendering while disk or hashes wait.
 const update:AudioRestoreUpdate=mutation=>{
  const previous=audioRestoreRender;audioRestoreRender=mark;
  try{return mutation()}finally{audioRestoreRender=previous}
 };
 flight.done=Promise.resolve().then(async()=>{
  try{do{
   flight.again=false;
   if(!valid())return;
   const memory:{id:string;sourceKey:string}[]=[];
   try{
    const rows=await store.savedAudio((id,sourceKey)=>{
     if(!valid())return false;
     const need=candidate(id,sourceKey);
     if(need&&need!=='disk')memory.push({id,sourceKey});
     return need==='disk';
    });
    if(!valid())return;
    for(const row of rows){
     if(!valid())return;
     const need=candidate(row.parent.clipId,row.parent.sourceKey);
     if(need!=='disk')continue;
     const invalidBytes=()=>store.discardCorruptAudio(row.parent,row.audio,row.bytes);
     if(!row.source&&row.parent.sourceKey===room.sourceKey&&JSON.stringify(clips.card(row.parent.clipId))===JSON.stringify(row.parent)){
      await audioAssets.restoreLocal(row.audio,row.bytes,valid,update,invalidBytes).catch(()=>{});
     }
    }
    for(const {id,sourceKey} of memory){
     if(!valid())return;
     const need=candidate(id,sourceKey);if(!need||need==='disk')continue;

     await audioAssets.restoreLocal(need.audio,undefined,valid,update).catch(()=>{});
    }
    if(valid()&&failedAudioReads.delete(store))storageController.external('Saved audio checked on this device.');
   }catch{
    if(valid()){failedAudioReads.add(store);storageController.external(savedMediaReadProblem(),true)}
   }
  }while(flight.again&&valid())}finally{
   if(audioHydration===flight)audioHydration=undefined;
   if(dirty&&valid())renderClips();
  }
 });
 audioHydration=flight;return flight.done;
}
function persistCurrentAudio(){for(const item of audioAssets.localSnapshot())persistSavedAudio(item.parent,item.card,item.bytes);}
function persistSavedStill(parent:import('./clip-contract').ClipCard,card:import('./clip-still-contract').ClipStillCard,bytes:Uint8Array){
 const store=clips.viewingStore();if(!store||!storagePreference.desired||!localSocialPlaybackCurrent())return;
 void store.saveStill(parent,card,bytes).catch(()=>{if(clips.viewingStore()===store&&storagePreference.desired){stillStorageFailed=true;storageController.external('Some pictures could not be saved on this device. They remain available in this page.',true)}});
}
function persistProgrammeStill(copy:import('./programme-still-contract').ProgrammeStillCopy){
 const store=clips.viewingStore(),until=viewingRoomUntil;
 if(!store||!until||!storagePreference.desired||!localSocialPlaybackCurrent())return;
 void store.saveProgrammeStill(copy,until).catch(()=>{
  if(clips.viewingStore()===store&&viewingRoomUntil===until&&storagePreference.desired){
   stillStorageFailed=true;
   storageController.external('Some pictures could not be saved on this device. They remain available in this page.',true);
  }
 });
}
let stillHydration:Promise<void>|undefined,stillHydrationAgain=false;
function hydrateSavedStills(){
 if(stillHydration){stillHydrationAgain=true;return stillHydration}
 const store=clips.viewingStore(),room=joinedRoom,until=viewingRoomUntil;if(!store||!room||!until||!storagePreference.desired||!localSocialPlaybackCurrent())return Promise.resolve();
 const valid=()=>clips.viewingStore()===store&&joinedRoom===room&&viewingRoomUntil===until&&storagePreference.desired&&localSocialPlaybackCurrent();
 const restoreClipStills=async()=>{
  const rows=await store.savedStills();
  for(const row of rows){
   if(!valid())return;
   try{
    if(row.source||row.parent.sourceKey!==room.sourceKey||!clips.list().some(card=>JSON.stringify(card)===JSON.stringify(row.parent)))continue;
    const id=stillId(row.card);
    const cached=stills.objectAssociations(row.card.imageDescriptor.infoHash).some(item=>item.id===id)
     &&stills.list().some(card=>JSON.stringify(card)===JSON.stringify(row.card));
    if(!cached)await stills.restoreLocal(row.card,row.bytes,valid);
   }catch{/* Missing authority or a changed parent must not block other images. */}
  }
 };
 const restoreProgrammeStills=async()=>{
  const copies=await store.savedProgrammeStills(until);
  if(valid()){await programmeStills.restoreLocal(copies,valid);if(valid())coverFromCurrentFeed();}
 };
 const run=Promise.allSettled([restoreClipStills(),restoreProgrammeStills()]).then(results=>{
  if(!valid())return;
  if(results.some(result=>result.status==='rejected')){
   failedPictureReads.add(store);
   storageController.external(savedMediaReadProblem(),true);
  }else if(failedPictureReads.delete(store))storageController.external('Saved pictures checked on this device.');
  renderClips();
 });
 stillHydration=run.finally(()=>{stillHydration=undefined;if(stillHydrationAgain){stillHydrationAgain=false;void hydrateSavedStills()}});return stillHydration;
}
function persistCurrentStills(){
 for(const item of stills.localSnapshot())persistSavedStill(item.parent,item.card,item.bytes);
 for(const item of programmeStills.localSnapshot())persistProgrammeStill(item);
}
function roomStorageProblem() {
 if (!storagePreference.desired) return '';

 if (viewingStorageFailure) return viewingStorageFailure;
 const readProblem = savedMediaReadProblem();
 if (readProblem) return readProblem;
 if (audioStorageFailed) return 'Some audio could not be saved on this device. It remains available in this page.';
 if (stillStorageFailed) return 'Some pictures could not be saved on this device. They remain available in this page.';
 if (failedTextRoom&&failedTextRoom===joinedRoom) return 'Some room text could not be saved or restored on this device.';
 if (memberHydrateFailed) return 'Could not restore member posts on this device. New messages remain in this page.';
 if (memberWrites.failed) return 'Could not save some member posts on this device. They remain in this page.';
 return '';
}

const storageController=createClipStorageDefault({
 enabled:()=>clips.storageEnabled(),
 failureReason:()=>clips.postStorageFailure(),
 needsRetry:()=>!clips.postStorageEnabled()||!!durableViewing&&!durableViewing.hydrated||!!roomStorageProblem(),
 busy:()=>clips.busy,
 async enable(){
  const d=durableViewing;
  if(d&&!d.hydrated)startDurableOpening();
  try {
   if(clips.postStorageEnabled()){
    if(d&&!d.hydrated){await d.hydrate();releaseDurableOpening(d)}

    const store=clips.viewingStore();
    if(store&&failedAudioReads.has(store))await hydrateSavedAudio();
    await hydrateSavedStills();
    if(audioStorageFailed){audioStorageFailed=false;persistCurrentAudio()}
    if(stillStorageFailed){stillStorageFailed=false;persistCurrentStills()}
    if(viewingStorageFailure&&d===durableViewing&&d&&await d.flush()&&d===durableViewing)viewingStorageFailure='';
    if(memberHydrateFailed)await hydrateMembers();else await flushMembers();
    if(hydratedTextRoom!==joinedRoom||failedTextRoom===joinedRoom)await retainCurrentRoomText();
    return;
   }
   await clips.enableStorage();

   if(d&&d===durableViewing&&clips.viewingStore()){
    await d.hydrate();releaseDurableOpening(d);
    if(viewingStorageFailure&&d===durableViewing&&await d.flush()&&d===durableViewing)viewingStorageFailure='';
    await hydrateMembers();
   }
   persistCurrentAudio();persistCurrentStills();
   await hydrateSavedAudio();await hydrateSavedStills();await retainCurrentRoomText();
  } finally { releaseDurableOpening(d) }
 },
 remove:async(id,key)=>{archiveNetworkClose();const old=archiveController;archiveController=undefined;archiveScope=undefined;archiveStore=undefined;archiveBoot=false;archiveMissing=false;archiveHeads.clear();const [,result]=await Promise.all([clips.deleteStorage(id,key),old?.delete(),keptPage?.purgeGuest(id)]);if(old&&result!=='deleted')throw Error('Audio deletion unavailable')},
 beforeRemove:()=>{releaseDurableOpening();audioStorageFailed=false;stillStorageFailed=false;audioPlayer.stop();audioAssets.clearLocal();stills.clearLocal();memberStorageEpoch++;memberWrites.reset();memberHydrateFailed=false;durableViewing?.close();durableViewing=undefined;durableUntil=0;viewingStorageFailure='';hydratedTextRoom=failedTextRoom=undefined;cancelClipOperation();clearClipPlayer()},
 show(view){
  storageDeleting=view.deleting;
  const issue=roomStorageProblem();
  storageRetry=view.retry||!!issue||(storagePreference.desired&&(archiveStatus?.readiness==='unavailable'||archiveMissing&&(archiveWaitReason==='unavailable'||archiveRepairState==='timed-out')));
  storageClipMessage=clips.postStorageFailure()==='blocked'?view.message:issue||view.message;
  storageMessage=storageClipMessage+archiveStorageText();
  const box=$<HTMLInputElement>('clip-storage-opt-in');if(box)box.checked=view.checked;
  renderClips();
 }
},storagePreference);
function activateRoomStorage(current:()=>boolean){
 const room=joinedRoom;
 if(!room)return;
 queueMicrotask(()=>{
  if(!current()||joinedRoom!==room)return;
  // A reconnect can reuse the owner's open database with a newly bound publisher hub.
  if(clips.storageEnabled()&&clips.postStorageEnabled()){
   void hydrateSavedAudio();
   void hydrateSavedStills();
  }
  storageController.attach({...room,current:()=>current()&&joinedRoom===room});
 });
}
function downloadVerifiedLocalVideo(postId:string,assetId:string,signal:AbortSignal){
 const room=joinedRoom;
 const owner=clipOwner(postId);const authorised=()=>!!owner&&clipOwner(postId)?.card===owner.card&&(assetId===postId||clipAssetOwner(assetId)?.card===owner.card)&&!!room&&joinedRoom===room&&localSocialPlaybackCurrent()&&!signal.aborted;
 if(!authorised())throw Error('Room access is unavailable');
 return clips.readLocal(assetId,signal,authorised);
}
// All detection stays on the sharer's browser and uses the master capture's clock.
let screenReadingTrack: MediaStreamTrack | undefined;
const visualReadingPolicy=createVisualReadingPolicy();
function localSpeechCoversProgramme(){
 const track=transcriptSource?.track;
 return transcriptEnabled()&&transcriptActive&&!!track&&track.readyState==='live'&&track.enabled&&!track.muted;
}
function visualScorePending(){return hostProgrammeEvents?.detector.awaitingScoreConfirmation()??false}
const dramaProfile=()=>programmeListing.profile()==='drama';
const footballEventProfile=()=>programmeListing.profile()==='football';
// The sparse page applies to every kind of programme (ADR-130). Only the cues that are about football are football's.
function footballMoments(){return highlights.enabled&&footballEventProfile()}
function sparseNonFootballWriting(){return highlights.enabled&&momentWriting()&&!footballEventProfile()}
const momentWriting=()=>highlights.writing==='moments';
type ScoreDeliveryCandidate = {
 observation:ScreenScoreObservation; lastOld:number; confirmed:number;
 highlight?:{firstChanged:number;score:ScoreChangeReading};
};
const scoreDelivery=createScoreHighlightDelivery();
let scoreCueRevision=0;
/** Keep the ordinary score report available if a transition lacks other goal evidence. */
const observedScoreKey=(s:{home:string;away:string;homeGoals:number;awayGoals:number})=>
 `${s.home}:${s.away}:${s.homeGoals}:${s.awayGoals}`;
type HostProgrammeEvents={
 id:string; startedAt:number; signal:AbortSignal; owner:StoryOwner;
 detector:ReturnType<typeof createProgrammeEventFusion>; queue:ProgrammeEvent[]; sending:boolean;
 scoreCandidates:Map<string,ScoreDeliveryCandidate>; handledScores:Map<string,number>;
 /** Score transitions offered to the recorder, indexed by the frames that bracket the change. */
 scoreClips:ScoreClipEvidence[];
 lastVotedChangeMs?:number;
 votedSuggestions:number; acceptedSuggestions:number;
 picture:ReturnType<typeof createFootballPictureClock>;
};
let hostProgrammeEvents:HostProgrammeEvents|undefined;
const programmeEventsCurrent=(scope:HostProgrammeEvents)=>scope===hostProgrammeEvents&&!scope.signal.aborted&&storyOwnerCurrent(scope.owner);
function setProgrammeEventSource(source?:TranscriptSource,programmeChanged=false){
 if(!source||!storyOwner){hostProgrammeEvents=undefined;scoreDelivery.reset();screenReading.resetScoreCue();return}
 if(!programmeChanged&&hostProgrammeEvents?.signal===source.signal&&hostProgrammeEvents.owner===storyOwner)return;
 scoreDelivery.reset();
 screenReading.resetScoreCue();
 const capture:HostProgrammeEvents={
  id:randomKey(),startedAt:source.startedAt,signal:source.signal,owner:storyOwner,queue:[],sending:false,
  scoreCandidates:new Map(),handledScores:new Map(),scoreClips:[],picture:createFootballPictureClock(),
  votedSuggestions:0,acceptedSuggestions:0,
  detector:createProgrammeEventFusion({football:footballEventProfile(),spokenLeadHighlights:footballMoments,goalTension:()=>footballMoments()&&highlights.goalTension===true,onScoringHighlight:(at,span,coarse,support)=>{
   if(!programmeEventsCurrent(capture))return;
   const origin=capture.startedAt;
   const callAt=origin+at;
   if(coveredByScoreClip(capture.scoreClips,callAt))return;
   if(!moments.observeScoringCall(callAt,{startMs:origin+span.startMs,endMs:origin+span.endMs},support==='attack-and-result'))return;
   // Let the existing recorder combine the board and the fuller spoken cut
   // when both independently belong to this play.
   if(coarse||!footballMoments()||!matchCurrent())return;
   const matching=[...capture.scoreCandidates].filter(([,candidate])=>
    candidate.highlight&&callMatchesScoreFrames(callAt,candidate.lastOld,candidate.highlight.firstChanged));
   if(matching.length!==1)return;
   const [key,candidate]=matching[0];
   capture.scoreCandidates.delete(key);
   rememberScoreDelivery(capture,key,callAt);
   offerScreenScore(capture,candidate);
  },onReactedChance:span=>{
   const source=transcriptSource;
   if(!source||source.signal!==capture.signal||!programmeEventsCurrent(capture)||!footballMoments())return;
   const offset=source.startedAt-capture.startedAt;
   moments.observeExcitement(span.startMs-offset,span.endMs-offset,'chance');
  },onEvent:(event,frames,followUp)=>{
   if(!programmeEventsCurrent(capture))return;
   if(event.kind==='goal'){
    const origin=capture.startedAt, score=event.score;
    if(score){
     const key=observedScoreKey({...score,homeGoals:score.toHome,awayGoals:score.toAway});
     capture.scoreCandidates.delete(key);
     rememberScoreDelivery(capture,key,origin+event.atMs);
    }
    if(highlights.enabled)programmeStillCapture.noteMoment();
    if(!coveredByScoreClip(capture.scoreClips,origin+event.atMs,score))moments.observeFusedGoal(origin+event.atMs,frames&&score?{
     score,lastOldMonoMs:origin+frames.lastOldMs,firstChangedMonoMs:origin+frames.firstChangedMs,
    }:undefined,{startMs:origin+event.startMs,endMs:origin+event.endMs},followUp);
   }
   if(capture.queue.length<24)capture.queue.push(event);
   void sendProgrammeEvents(capture);
  }}),
 };
 hostProgrammeEvents=capture;
}
function rememberScoreDelivery(capture:HostProgrammeEvents,key:string,at:number){
 capture.handledScores.set(key,at);
 while(capture.handledScores.size>24)capture.handledScores.delete(capture.handledScores.keys().next().value!);
}
function scoreCueEnabled(){
 const capture=hostProgrammeEvents;
 return !!capture&&programmeEventsCurrent(capture)&&role==='host'&&roomProfile===CHAT_ROOM_PROFILE&&moments.active&&
  screenReadingTrack?.readyState==='live'&&$<HTMLInputElement>('screen-reading-opt-in').checked&&footballEventProfile()&&!programmeAdActive();
}
function registerScreenScore(observation:ScreenScoreObservation,lastOld:number,confirmed:number,highlight?:ScoreDeliveryCandidate['highlight']){
 const capture=hostProgrammeEvents,now=performance.now();
 if(!capture||!scoreCueEnabled()||lastOld<capture.startedAt||now-confirmed>=5_000)return;
 const key=observedScoreKey(observation);
 if(capture.handledScores.has(key))return;
 const prior=capture.scoreCandidates.get(key);
 if(prior&&(!highlight||prior.highlight))return;
 if(highlight)programmeStillCapture.noteMoment();
 capture.scoreCandidates.set(key,{observation,lastOld,confirmed,highlight});
 while(capture.scoreCandidates.size>8)capture.scoreCandidates.delete(capture.scoreCandidates.keys().next().value!);
}
function selectScoreHighlight(lastOld:number,firstChanged:number,confirmed:number,score:ScoreChangeReading,observation:ScreenScoreObservation){
 registerScreenScore(observation,lastOld,confirmed,{firstChanged,score});
}
function offerScreenScore(capture:HostProgrammeEvents,candidate:ScoreDeliveryCandidate){
 const {observation,lastOld,confirmed,highlight}=candidate;
 const source=transcriptSource,track=screenReadingTrack,revision=scoreCueRevision,roomSession=session;
 if(!source||lastOld<source.startedAt)return;
 const anchor=highlight?.firstChanged??confirmed;
 const deadline=highlight?anchor+SCORE_HIGHLIGHT_LIFETIME_MS:Math.max(confirmed,performance.now());
 const current=()=>session===roomSession&&screenReadingTrack===track&&scoreCueRevision===revision&&
  scoreCueEnabled()&&matchCurrent()&&source===transcriptSource&&!source.signal.aborted&&programmeEventsCurrent(capture)&&
  performance.now()<deadline+5_000&&!capture.detector.overlaps(lastOld-capture.startedAt,confirmed-capture.startedAt)&&
  !capture.detector.suppressesGoal(anchor-capture.startedAt);
 scoreDelivery.start(current,deadline,guard=>publishScreenReading(observation,guard),
  highlight&&scoreClipWanted({sparse:highlights.enabled,hasSpeechTrack:!!source.track,hasHighlight:true}) ? (guard,outcome)=>{
   // Remembered from the offer, not the commit, so a detector report that arrives while the clip is exporting is not cut again.
   let committed=false;
   const evidence={lastOld,firstChanged:highlight.firstChanged,score:highlight.score,available:()=>committed||guard()};
   const accepted=moments.observeScoreChange(lastOld,highlight.firstChanged,confirmed,guard,highlight.score,{
    committed:()=>{committed=true;outcome.committed()},
    unavailable:()=>outcome.unavailable(),
   });
   if(accepted){capture.scoreClips.push(evidence);while(capture.scoreClips.length>16)capture.scoreClips.shift()}
   return accepted;
  } : undefined);
}
async function publishScreenReading(score:ScreenScoreObservation,current:()=>boolean){
 for(let attempt=0;attempt<3&&current();attempt++){
  try {await matchRoom.publishScreenScore(score,current);return;}
  catch {if(attempt<2)await new Promise(resolve=>setTimeout(resolve,250));}
 }
}
async function sendProgrammeEvents(capture:HostProgrammeEvents){
 const current=()=>programmeEventsCurrent(capture)&&matchCurrent()&&roomId===capture.owner.roomId&&sourceKey===capture.owner.sourceKey;
 if(capture.sending||!current()||matchPending)return;
 capture.sending=true;
 try{
  while(current()&&capture.queue.length&&!matchPending){
   const event=capture.queue[0];
   try{await matchRoom.publishProgrammeEvent({...event,captureId:capture.id},current)}
   catch(error){if(!current() || error instanceof Error&&error.message==='Match update busy')return}
   if(!current())return;
   capture.queue.shift();
  }
 }finally{capture.sending=false}
}
function programmeAdActive(){return hostProgrammeEvents?.detector.active()??false}
function programmeAdOverlaps(startMs:number,endMs:number){
 const capture=hostProgrammeEvents,source=transcriptSource;
 if(!source||!capture)return false;
 const offset=source.startedAt-capture.startedAt;
 return capture.detector.overlaps(startMs+offset,endMs+offset);
}
function programmeEventTick(){
 const capture=hostProgrammeEvents;
 if(!capture||!programmeEventsCurrent(capture))return;
 capture.detector.resetFootball(footballEventProfile());
 const now=performance.now();
 capture.detector.advance(now-capture.startedAt);
 if(matchCurrent())for(const [key,candidate] of capture.scoreCandidates){
  const anchor=candidate.highlight?.firstChanged??candidate.confirmed;
  // With no local speech stream there is no delayed ASR to wait for.
  const speechCanArrive=transcriptEnabled()&&transcriptSource?.track?.readyState==='live';
  const clipWanted=scoreClipWanted({sparse:highlights.enabled,hasSpeechTrack:!!transcriptSource?.track,hasHighlight:!!candidate.highlight});
  if(!scoreCandidateDue({now,anchor,speechCanArrive,awaitingAudioGoal:speechCanArrive&&capture.detector.awaitingAudioGoal(anchor-capture.startedAt),clipWanted}))continue;
  capture.scoreCandidates.delete(key);
  rememberScoreDelivery(capture,key,anchor);
  offerScreenScore(capture,candidate);
 }
 void sendProgrammeEvents(capture);
}
function programmeAudioObservation(source:TranscriptSource,input:Exclude<ProgrammeEventInput,{kind:'scoreboard'}>){
 const capture=hostProgrammeEvents;
 if(!capture||!programmeEventsCurrent(capture)||source.signal!==capture.signal||source!==transcriptSource)return;
 const offset=source.startedAt-capture.startedAt;
 if(input.kind==='asr'&&visualReadingPolicy.speech(input.text)&&footballEventProfile())screenReading.wake();
 if(input.kind==='asr'&&!input.coarse&&transcriptEnabled())programmeStillCapture.observeSpeech(input);
 capture.detector.observe({...input,startMs:offset+input.startMs,endMs:offset+input.endMs});
 programmeEventTick();
}
async function grabScoreboardStrip(hint:ScoreRibbonHint|undefined,frameCaptured:()=>void){
 const track=screenReadingTrack,Capture=(window as any).ImageCapture;if(!track||track.readyState!=='live'||!moments.active||typeof Capture!=='function')return;
 const frame:ImageBitmap=await new Capture(track).grabFrame();
 try{
  frameCaptured();
  return await cropScreenReadingFrame(frame,hint,scoreWatchOn());
 }finally{frame.close()}
}
async function loadScreenReader(signal:AbortSignal, parameters?:Record<string,string>):Promise<ScreenReadingEngine>{
 const url=(path:string)=>new URL(path,location.origin).href;
 const module=await import(url(OCR_RUNTIME.engine));
 return module.createScreenReadingEngine({worker:url(OCR_RUNTIME.worker),core:url(OCR_RUNTIME.core),lang:url(OCR_RUNTIME.lang)},parameters,{signal});
}
// A named music or talk programme can have visual transitions even when dialogue offers no cue.
const scenePictureProfile=()=>dramaProfile()||(highlights.enabled&&programmeListing.profile()==='general'&&!!programmeListing.active());
const dramaScreen=createDramaScreen({
 load:signal=>loadScreenReader(signal,{}),
 observe:(scene,current)=>{
  const sameProgramme=()=>current()&&scenePictureProfile();
  if(sameProgramme())programmeStillCapture.noteMoment();
  moments.observeScene(scene,sameProgramme);
 },
 status:text=>{const status=$('screen-reading-status');if(scenePictureProfile()&&status)status.textContent=text},
});
// The score watch (ADR-131) votes across samples of the located ribbon and asks for footage when the score goes up
// by one. It never posts a score: that stays with the checks of the reader above.
const scoreWatchOn=()=>highlights.scoreWatch!==false&&footballMoments()&&scoreCueEnabled();
let scoreWatchTrack:unknown;
const scoreWatch=createScoreWatch({onChange:scoreWatchHighlight});
function scoreWatchHighlight(change:ScoreWatchChange){
 const capture=hostProgrammeEvents;
 if(!capture||!programmeEventsCurrent(capture)||!scoreWatchOn())return;
 capture.votedSuggestions++;
 if(!matchCurrent())return;
 const origin=capture.startedAt;
 const play=capture.detector.scorePlayAt(change.lastOldMs-origin,change.firstNewMs-origin,capture.lastVotedChangeMs);
 const playMs=play===undefined?capture.picture.locate(change,origin+(capture.lastVotedChangeMs??0)):origin+play;
 capture.lastVotedChangeMs=change.firstNewMs-origin;
 const call=scoreWatchCall({...change,playMs});
 // The recorder compares this transition to footage actually published. A pending
 // numeric-score offer can still fail, and a withdrawn goal can recur much later.
 if(!call||call.callMs<capture.startedAt)return;
 if(moments.observeScoreWatch(change,playMs))capture.acceptedSuggestions++;
}
const screenReading=createScreenReading({
 onRibbons(atMonoMs,ribbons,timing){
  if(scoreWatchTrack!==screenReadingTrack){scoreWatchTrack=screenReadingTrack;scoreWatch.reset()}
  if(scoreWatchOn())scoreWatch.observe(atMonoMs,ribbons,timing);else scoreWatch.reset();
 },
 onScoreCueReset(){scoreWatch.reset();hostProgrammeEvents?.picture.reset()},
 ribbonVotePending:()=>scoreWatchOn()&&scoreWatch.pending(),ribbonWatch:scoreWatchOn,
 recentPlayBreak(){
  const now=performance.now();
  return scoreWatch.tracking(now)&&!!hostProgrammeEvents?.picture.recentBreak(now);
 },
 grab:grabScoreboardStrip,captureIdentity:()=>screenReadingTrack,relaxedPolling:()=>visualReadingPolicy.relaxed(footballEventProfile(),localSpeechCoversProgramme(),visualScorePending()),scoreCueEnabled,onScreenScore:registerScreenScore,onScoreChange:selectScoreHighlight,
 onProgrammeFrame(atMonoMs,decision){
  const capture=hostProgrammeEvents;
  if(!capture||!programmeEventsCurrent(capture)||screenReadingTrack?.muted)return;
  const atMs=atMonoMs-capture.startedAt;
  if(!Number.isFinite(atMs)||atMs<0)return;
  capture.detector.resetFootball(footballEventProfile());
  const layout=decision.edge&&decision.scoreCueLayout?`${decision.edge}/${decision.scoreCueLayout}`:undefined;
  capture.detector.observe({kind:'scoreboard',atMs,score:decision.reading?.score,clock:decision.reading?.clock,layout});
 },
 awaitingProgrammeConfirmation:()=>hostProgrammeEvents?.detector.awaitingScoreConfirmation()??false,
 changed:showScreenReading,
 load:loadScreenReader
});
function syncScreenReading(){
 const scenes=scenePictureProfile(),read=$<HTMLInputElement>('screen-reading-opt-in').checked;
 const label=scenes?'Use picture changes and title cards to find scene clips on this device':'Read the scoreboard or round number on this device';
 $('screen-reading-label').textContent=label;
 const entryLabel=$('entry-score-label');
 if(entryLabel)entryLabel.textContent=label;
 const enabled=role==='host'&&moments.active&&screenReadingTrack?.readyState==='live'&&read;
 $('screen-reading-help').textContent=scenes?'This device checks for picture changes and uses a local reader (about 7 MB) to look for centred title cards. These observations can select and label scene clips in the room.':'A local reader (about 7 MB) looks for a score, clock or round number. It can add a score update to the room. For football, it can use a score change and camera cuts to find earlier play in the recent recording. Shared commentary and crowd sound can also help. Check the video before trusting a suggestion.';
 const wasReading=screenReading.state().enabled;
 screenReading.enable(!!enabled&&!scenes);
 if(wasReading&&scenes){$('screen-reading-status').textContent='';$('screen-reading-result').hidden=true;}
 dramaScreen.sync(enabled&&scenes?screenReadingTrack:undefined,read,programmeListing.active()?.title,highlights.enabled&&programmeListing.profile()==='general');
}
function showScreenReading(){
 const status=document.getElementById('screen-reading-status'),result=document.getElementById('screen-reading-result'),text=document.getElementById('screen-reading-text');if(!status||!result||!text)return;
 const s=screenReading.state(),m=s.metrics,seconds=(ms:number)=>(ms/1000).toFixed(1);
 status.textContent=s.phase==='off'?'':s.phase==='loading'?'Downloading the text recogniser to this laptop…':s.phase==='failed'?'Screen reading stopped. Turn the trial off and on to try again.':typeof (window as any).ImageCapture!=='function'?'This browser cannot take a still from the shared screen, so nothing is being read.':!m.reads?`Recogniser ready in ${seconds(m.loadMs??0)} s. Waiting for a shared screen to read.`:`Checking both edges of the shared picture on this laptop. Football scores are checked more often when a board is visible and the laptop can keep up. Recogniser ready in ${seconds(m.loadMs??0)} s; last read took ${m.lastReadMs} ms (average ${Math.round(m.totalReadMs/m.reads)} ms over ${m.reads}); ${m.withScore} of those pictures contained a recognisable score.`;
 if(s.phase==='watching'&&m.recoveries){
  status.textContent+=' Scoreboard reader restarted '+(m.recoveries===1?'once.':'twice.');
 }
 if(s.phase==='watching'&&m.reads&&scoreWatchOn()){
  const following=scoreWatchTrack===screenReadingTrack&&scoreWatch.tracking(performance.now());
  status.textContent=(following?'Following the scoreboard for goal clips. ':'Waiting for a readable scoreboard for goal clips. ')+status.textContent;
  const capture=hostProgrammeEvents;
  if(capture&&programmeEventsCurrent(capture)){
   const progress=scoreWatchProgress(capture.votedSuggestions,capture.acceptedSuggestions);
   if(progress)status.textContent=progress+' '+status.textContent;
  }
 }
 const graphic=currentScreenGraphic(s,Date.now());
 result.hidden=!graphic;text.textContent=graphic?`On screen: ${screenReadingText(graphic)}.`:'';
}
function showVideoBytes(){
 const el = document.getElementById('video-bytes-state');
 if (!el) return;
 const {automatic, manual} = viewer.receivedPeerBytes();
 const size = (n:number) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MiB' : Math.ceil(n / 1024) + ' KiB';
 const text = automatic || manual
  ? `Verified video data received from peers on this page: ${size(automatic)} automatic, ${size(manual)} requested by you.`
  : '';
 if (el.textContent !== text) el.textContent = text;
}
let keyMomentCache:Set<string>|undefined;
const keyMomentsOnly=()=>(document.getElementById('stream-video-key-only') as HTMLInputElement|null)?.checked===true;
function currentKeyMomentClips(){
 if (!keyMomentCache) {
  keyMomentCache = keyMomentClips(commentary.list(), commentary.proofState, allClips(), (kind,id)=>programmePositions.get(kind,id));
  queueMicrotask(()=>{keyMomentCache=undefined});
 }
 return keyMomentCache;
}
// Keep the host's original finish available under cache pressure even when
// the Editor is offline. This does not opt a viewer into downloading anything.
function preferredHostClips(){
 const ids=new Set(currentKeyMomentClips());
 for(const card of clips.list())if(goalClipCandidate(card.caption))ids.add(card.clipId);
 return [...ids];
}
function uploadObjectPriority(hash:string){
 const primaryAllowed=role==='host'||selectedForwarding();
 return preferUploadObject({
  entries:commentary.list(),proofState:commentary.proofState,clips:allClips(),
  position:(kind,id)=>programmePositions.get(kind,id),
  associations:[...(primaryAllowed?clips.clipAssociations(hash):[])],
  otherServable:(primaryAllowed&&(audioAssets.canServeHash(hash)||stills.canServeHash(hash)||programmeStills.canServeHash(hash)))
 });
}
function keyMomentVideo(card:ClipCard){
 return currentKeyMomentClips().has(card.clipId);
}
function automaticVideo(card:ClipCard){
 return !keyMomentsOnly() || keyMomentVideo(card);
}
function refreshVideoEligibility(){
 keyMomentCache = undefined;
 if (keyMomentsOnly()) viewer.recheckAutomatic();
}
function renderEditorEvidence(){
 renderTimeline();
 refreshVideoEligibility();
}
const viewer=createClipViewer({bulkClock:()=>engine?.bulkClock,canRecoverPlayback:()=>programme.state.intent!=='paused'&&!programme.visualPaused&&!programme.state.visual.blocked&&programme.state.blocked!=='video',automatic:automaticVideo,priority:keyMomentVideo,waitForPosition:()=>durableViewing?.waitForHydration()??durableOpening,waitForBookmark:()=>mediaPreference()==='auto'&&storagePreference.desired?(durableViewing?.waitForHydration()??durableOpening):undefined,progressive:()=>clipStartupModeForRoom==='progressive',onRetainedPausedReconnect:showRetainedClipCue,downloadVerifiedLocal:downloadVerifiedLocalVideo,viewingPosition:(...args)=>viewingPosition('video',...args),prepareOnly:true,clickOnly:true,localPlaybackCurrent:localSocialPlaybackCurrent,canContinueLocal:()=>(programme.state.owner==='video'||programme.state.visual.playing)&&!clipVideo.paused,fallbackChild:fallbackClipRepresentation,recoveryChild:recoveryClipRepresentation,playbackFailed:(id,reason)=>videoReport.failed(id,reason),canStageAsset:id=>!clipAssetOwner(id)?false:clips.canStageAsset(id),canResumeAsset:id=>!clipAssetOwner(id)?false:clips.canResumeAsset(id),availableMoment:availablePlayableClip,representation:chooseClipRepresentation,bookmarkedLocal:bookmarkedLocalVideo,localRepresentationByHash:savedClipRepresentation,representationCurrent:(id,asset)=>!clipOwner(id)?false:clips.representationCurrent(id,asset),canResume:id=>!clipOwner(id)?false:clips.canResume(id),discardResume:id=>{clips.discardResume(id);},retainResumeFor:id=>{clips.retainResumeFor(id);},delivery:()=>roomDelivery.current,cards:allClips,has:id=>!clipAssetOwner(id)?false:clips.has(id),available:id=>!clipAssetOwner(id)?0:clips.available(id),download:(id,signal,onProgress,localOnly,options)=>!clipAssetOwner(id)?Promise.reject(Error('Clip unavailable')):clips.download(id,signal,onProgress,localOnly,options),current:()=>!!role&&roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN,busy:()=>clips.busy,beforeAutomaticPlay:()=>mayStartAutomaticVideo(),layoutAutomaticEnd:change=>directorScroll.layout(change),onAutomaticEnd:()=>{},onReplayAccepted:()=>director.cancel(),onPlaybackStart:()=>{clearRetainedClipCue();director.cancel()},programmeSelect:(id,action)=>{if(action==='play')programmeSelected('video',id,'manual');else if(programmeVideoToken&&programme.state.selection?.kind==='video'&&programme.state.selection.id===id)programme.skipClip(programmeVideoToken)},programmeReady:(id,origin,proof)=>programmeReady('video',id,origin,proof),programmeClear:token=>programme.clearVisual(token),programmeEnd:(id,why)=>programmeEnd('video',id,why),programmePause:()=>programmePause('video'),programmeResume:()=>programme.resumeVisual(),beforeClear:()=>{clearRetainedClipCue();if($('clip-player')?.contains(document.activeElement)||$('clip-playback')?.contains(document.activeElement)){try{feedGrid.focusTarget.focus({preventScroll:true})}catch{feedGrid.focusTarget.focus()}}timelineView.layoutMedia(()=>clipStage.park());},video:clipVideo,status:streamStatus,transfer:text=>{const el=$('watch-transfer');if(el)el.textContent=text;showVideoBytes()},changed:()=>{queueMicrotask(()=>{const resume=$<HTMLButtonElement>('watch-resume');if(resume){const p=programme.state,can=p.intent!=='paused'&&(viewer.canResume||(p.selection?.kind==='video'&&!p.selection.finished&&p.visual.blocked));resume.disabled=!can;resume.hidden=!can}renderClips()})}});
function downloadVerifiedLocalAudio(id:string,signal:AbortSignal){
 const room=joinedRoom,owner=clipOwner(id);const authorised=()=>!!owner&&clipOwner(id)?.card===owner.card&&!!room&&joinedRoom===room&&localSocialPlaybackCurrent()&&!signal.aborted;
 if(!authorised())throw Error('Room access is unavailable');
 return audioAssets.readLocal(id,signal,authorised);
}
const audioPlayer=createClipAudioPlayer({waitForPosition:()=>durableViewing?.waitForHydration()??durableOpening,downloadVerifiedLocal:downloadVerifiedLocalAudio,hasVerifiedLocal:id=>!clipOwner(id)?false:audioAssets.hasLocal(id),viewingPosition:(...args)=>viewingPosition('audio',...args),clickOnly:true,localPlaybackCurrent:localSocialPlaybackCurrent,canContinueLocal:()=>programme.state.owner==='audio'&&!clipAudio.paused,delivery:()=>roomDelivery.current,has:audioHas,cards:allAudio,current:()=>!!role&&roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN,usable:id=>audioHas(id)||audioAvailable(id)>0,download:audioDownload,audio:clipAudio,
 acquire:()=>{director.veto()},release:()=>{},
 onAutomaticEnd:()=>{},
 programmeSelect:(id,origin)=>origin==='manual'&&programme.state.selection?.kind==='audio'&&programme.state.selection.id===id&&programme.state.selection.token===programmeAudioToken&&!audioPlayer.userPaused,programmeReady:(id,origin)=>programmeReady('audio',id,origin),programmeEnd:(id,why)=>programmeEnd('audio',id,why),programmePause:()=>programmePause('audio'),programmeResume,
 onUserPause:()=>{director.veto()},
 onUserPlay:()=>{},
 beforeClear:()=>{if($('audio-playback')?.contains(document.activeElement)){try{feedGrid.focusTarget.focus({preventScroll:true})}catch{feedGrid.focusTarget.focus()}}audioStage.park()},
 status:text=>{const el=$('audio-status');if(el)el.textContent=text;streamStatus(text)},changed:()=>queueMicrotask(()=>renderClips())});
// Announcements still drive background retrieval, but only the native-ready
// receiver content is presented as a media card. Hidden rows remain staging
// targets so preparing a clip never depends on already seeing its placeholder.
timelineView.setSocialFeed(true);
// The room reads the Editor's reporting; recognised speech feeds the Editor and the sharer's corrections, not the feed (ADR-111).
// A device can opt back in for testing with localStorage 'same-end-transcript-posts' set to '1'; it changes only what that device shows.
timelineView.setTranscriptPosts(transcriptPostsWanted());
const director=createStreamDirector({
 candidates:()=>timelineView.directorCandidates(),
 valid:choice=>!browsingRoomHome()&&!document.hidden&&!audioPlayer.ownsPlayback&&timelineView.directorCandidates().some(candidate=>candidate.key===choice.key&&candidate.readable&&directorVersionMatches(choice,candidate)),
 present:choice=>{const target=timelineView.directorTarget(choice.key);if(!target)return false;directorScroll.move(target);return targetUnobscured(target.getBoundingClientRect(),readableViewport($('room-timeline')))},
 released:()=>viewer.wakeAutomatic(),
});
let readingVideoFocus=false;
refreshAutomaticAnchoring=()=>automaticFollowing.update(automaticFollowingEligible({viewer:role==='viewer'&&roomProfile===CHAT_ROOM_PROFILE,connected:ws?.readyState===WebSocket.OPEN&&hasUsablePeer(),visible:!browsingRoomHome()&&!document.hidden,reading:readingVideoFocus,enabled:viewer.enabled,highlights:viewer.mode==='highlights',suspended:viewer.suspended,userPaused:viewer.userPaused,manual:viewer.hasManualIntent||programme.state.intent==='manual'||programme.state.selection?.origin==='manual',programmePaused:programme.state.intent==='paused'}));
type FollowingTrace={seq:number;at:number;reason:string;reading:boolean;focusManaged:boolean;focused:'clip'|'replay'|'none';focusSerial:number;directorArmed:boolean;directorWaiting:boolean;callbackPhase:string;windowY?:number;timelineY?:number;windowDelta?:number;timelineDelta?:number;windowOwned?:boolean;timelineOwned?:boolean};
const followingTrace:FollowingTrace[]=[];
let followingSerial=0,followingTransitionCount=0,followingDropped=0,followingErrors=0;
let firstReadingEnter:FollowingTrace|undefined,firstUnownedScroll:FollowingTrace|undefined;
let lastTraceKey:string|undefined,lastFollowingReason='initial',lastDirectorReason='initial';
// Diagnostics must never change the control flow being observed.
function followingDiagnostic<T>(observe:()=>T):T|undefined {
 try{return observe()}catch{followingErrors++;return undefined}
}
function rawFollowingState(){
 const key=videoFocus.current;
 return {reading:readingVideoFocus,focusManaged:viewer.focusManaged,focused:(key?.startsWith('clip:')?'clip':key?.startsWith('replay:')?'replay':'none') as 'clip'|'replay'|'none',focusSerial:followingSerial,directorArmed:director.armed,directorWaiting:director.waiting,callbackPhase:directorScroll.phase};
}
function followingState(){
 return followingDiagnostic(()=>({available:true,...rawFollowingState(),lastReason:lastFollowingReason,directorLastReason:lastDirectorReason,transitionCount:followingTransitionCount,dropped:followingDropped,errorCount:followingErrors,firstReadingEnter:firstReadingEnter?{...firstReadingEnter}:null,firstUnownedScroll:firstUnownedScroll?{...firstUnownedScroll}:null,transitions:followingTrace.map(entry=>({...entry}))}))
  ?? {available:false,errorCount:followingErrors,transitionCount:followingTransitionCount,dropped:followingDropped,firstReadingEnter:null,firstUnownedScroll:null,transitions:[]};
}
function traceFollowing(reason:string,detail:Partial<Pick<FollowingTrace,'windowY'|'timelineY'|'windowDelta'|'timelineDelta'|'windowOwned'|'timelineOwned'>>={}){
 followingDiagnostic(()=>{
  if(!config?.testMode)return;
  const entry:FollowingTrace={seq:followingTransitionCount+1,at:performance.now(),reason,...rawFollowingState(),...detail};
  followingTransitionCount++;lastFollowingReason=reason;
  // Keep the first observed causal candidates even if the bounded tail fills.
  // callbackPhase is the phase when this callback runs, not proof of the scroll's origin.
  if(entry.reading&&!firstReadingEnter)firstReadingEnter={...entry};
  if(reason==='scroll-unowned'&&!firstUnownedScroll)firstUnownedScroll={...entry};
  followingTrace.push(entry);if(followingTrace.length>256){followingTrace.shift();followingDropped++}
 });
}
function vetoFollowing(reason:string){
 automaticFollowing.veto();
 let wasArmed=false;followingDiagnostic(()=>{if(config?.testMode)wasArmed=director.armed});
 director.veto();
 followingDiagnostic(()=>{if(wasArmed){lastDirectorReason=reason;traceFollowing(reason)}});
}
function applyVideoFocus(key:string|undefined,deliberate=false){
 if(browsingRoomHome())return;
 const target=timelineView.videoTargets().find(x=>x.key===key);
 let before:boolean|undefined;followingDiagnostic(()=>{if(config?.testMode)before=viewer.focusManaged});
 viewer.focus(target?.id,target?.presentation,deliberate&&!document.hidden);
 followingDiagnostic(()=>{if(config?.testMode&&(lastTraceKey!==key||before!==viewer.focusManaged)){lastTraceKey=key;followingSerial++;traceFollowing('focus-apply')}});
}
const videoFocus=createStreamVideoFocus({apply:applyVideoFocus,isHeld:()=>document.hidden||videoFocusHeld()});
const videoControlHold=createStreamControlHold();
function videoFocusHeld(){
 const active=document.activeElement as HTMLElement|null;
 return !!document.fullscreenElement||explicitProgrammePause||programme.visualPaused||viewer.hasManualIntent||audioPlayer.ownsPlayback||!!active&&(!!active.matches?.('input,textarea,select')||!!active.isContentEditable||videoControlHold.holdsControl(!!active.matches?.('button,a,summary')&&!!active.closest?.('#room-timeline')));
}
function mayStartAutomaticVideo(){
 if(browsingRoomHome()||document.hidden||programme.state.intent==='paused')return false;
 if(!readingVideoFocus)return !director.waiting;
 if(videoFocusHeld()||!videoFocus.current)return false;
 const target=timelineView.videoTargets().find(x=>x.key===videoFocus.current);if(!target)return false;
 const r=target.element.getBoundingClientRect(),bounds=readableViewport($('room-timeline'));
 return visibleMediaFraction(r,bounds)>=.2;
}
function updateVideoFocus(deliberate=false){
 if(browsingRoomHome()||!readingVideoFocus||!viewer.enabled)return;
 const bounds=readableViewport($('room-timeline'));
 if(document.hidden){videoFocus.update([],bounds,true);return}
 const hold=videoFocusHeld();
 const targets=timelineView.videoTargets();
 const candidates=targets.map(({key,element})=>{const r=element.getBoundingClientRect();return {id:key,top:r.top,bottom:r.bottom,visibleFraction:visibleMediaFraction(r,bounds)}});
 videoFocus.update(candidates,bounds,hold,deliberate);
 // Nothing visible yet is not a request to stop discovering/preparing media.
 // The separate presentation gate still preserves reading and playback intent.
 if(!hold){if(!targets.length)viewer.followLatest();viewer.wakeAutomatic()}
}
function beginReadingVideo(deliberate=false,reason='reading'){
 if(browsingRoomHome()||!role||roomProfile!==CHAT_ROOM_PROFILE||!viewer.enabled)return;
 const changed=!readingVideoFocus;
 if(changed){
  const owned=viewer.ownership,selection=viewer.selection;
  const key=owned?.origin==='auto'?(selection?.replayId?'replay:'+selection.replayId:'clip:'+owned.clipId):viewer.lastEndedFocusKey;
  const target=key&&timelineView.videoTargets().some(x=>x.key===key)?key:undefined;
  // Adopt the existing target without replacing the player; a hold or a
  // hidden document must not apply a new focus before it can be evaluated.
  videoFocus.adopt(target);
  if(!document.hidden&&!videoFocusHeld())applyVideoFocus(target);
 }
 readingVideoFocus=true;automaticFollowing.veto();director.veto();
 followingDiagnostic(()=>{if(config?.testMode)lastDirectorReason=reason});
 clipStage.reading();if(changed)traceFollowing(reason);updateVideoFocus(deliberate);
}
const focusView=document.defaultView,focusTimeline=$('room-timeline');
const focusScroll=createStreamScrollIntent({windowY:focusView?.scrollY??0,timelineY:focusTimeline.scrollTop});
let traceWindowY=focusView?.scrollY??0,traceTimelineY=focusTimeline.scrollTop;
function observeVideoScroll(windowY:number,timelineY:number){
 const ownership={window:directorScroll.ownsWindow(),timeline:directorScroll.ownsElement()};
 const moved=focusScroll.observe({windowY,timelineY},ownership);
 followingDiagnostic(()=>{if(config?.testMode){const windowDelta=windowY-traceWindowY,timelineDelta=timelineY-traceTimelineY;traceWindowY=windowY;traceTimelineY=timelineY;if(Math.abs(windowDelta)>=1||Math.abs(timelineDelta)>=1)traceFollowing(moved?'scroll-unowned':'scroll-owned',{windowY,timelineY,windowDelta,timelineDelta,windowOwned:ownership.window,timelineOwned:ownership.timeline})}})
 if(moved){videoControlHold.readerScrolled();beginReadingVideo(true,'reading-scroll')}else updateVideoFocus();
}
focusView?.addEventListener('scroll',()=>observeVideoScroll(focusView.scrollY,focusTimeline.scrollTop),{passive:true,capture:true});
focusView?.addEventListener('resize',()=>updateVideoFocus(),{passive:true});
document.addEventListener?.('visibilitychange',()=>{if(document.hidden)beginReadingVideo(false,'reading-hidden');else updateVideoFocus();refreshAutomaticAnchoring()});
document.addEventListener?.('fullscreenchange',()=>updateVideoFocus());
document.addEventListener?.('focusin',event=>{const target=event.target as HTMLElement|null;if(target?.matches?.('button,a,summary')&&target.closest?.('#room-timeline'))videoControlHold.arm();updateVideoFocus()});
for(const kind of ['pointerdown','keydown'] as const)document.addEventListener?.(kind,event=>{const target=event.target as HTMLElement|null;if(target?.matches?.('button,a,summary')&&target.closest?.('#room-timeline'))videoControlHold.arm()},true);
document.addEventListener?.('focusout',()=>queueMicrotask(updateVideoFocus));
function sameControlSource(a:ClipIdentity|undefined,b:ClipIdentity|undefined){return !a&&!b||!!a&&!!b&&a.kind===b.kind&&a.id===b.id&&a.token===b.token&&a.media===b.media&&a.source===b.source}
function syncFiniteClipControls(){
 const selection=programme.state.selection;
 for(const kind of ['video','audio'] as const){
  const media=kind==='video'?clipVideo:clipAudio,player=kind==='video'?viewer:audioPlayer,src=media.getAttribute('src');
  const next:ClipIdentity|undefined=selection?.kind===kind&&selection.ready&&!selection.finished&&player.selection?.clipId===selection.id&&src?{kind,id:selection.id,token:selection.token,media,source:src}:undefined;
  const group=$(kind==='video'?'video-position-controls':'audio-position-controls');if(group)group.hidden=!next;
  const previous=kind==='video'?videoControlIdentity:audioControlIdentity,controls=kind==='video'?videoControls:audioControls;
  if(!sameControlSource(previous,next)){if(kind==='video')videoControlIdentity=next;else audioControlIdentity=next;controls?.setSource(next)}else controls?.refresh();
 }
}
function adoptClipSeek(identity:ClipIdentity){
 const player=identity.kind==='video'?viewer:audioPlayer;
 if(!programme.canTakeManualControl(identity.kind,identity.id,identity.token)||!player.canTakeManualControl(identity.id,identity.source))return false;
 // Both prechecks and both state changes are synchronous; neither player mutation emits an observer.
 if(!player.takeManualControl(identity.id,identity.source))return false;
 if(!programme.takeManualControl(identity.kind,identity.id,identity.token))return false;
 if(identity.kind==='audio')viewer.holdAutomaticForManual();
 director.veto();directorScroll.cancel();return true;
}
videoControls=createProgrammeMediaControls({range:$<HTMLInputElement>('video-seek'),time:$('video-seek-time'),fullscreen:$<HTMLButtonElement>('video-fullscreen'),fullscreenTarget:$('clip-playback'),document,promoteManual:adoptClipSeek});
audioControls=createProgrammeMediaControls({range:$<HTMLInputElement>('audio-seek'),time:$('audio-seek-time'),fullscreen:$<HTMLButtonElement>('audio-fullscreen'),fullscreenTarget:$('audio-playback'),document,promoteManual:adoptClipSeek});
for(const type of ['wheel','touchmove','pointerdown'] as const)window.addEventListener(type,event=>{if(type==='pointerdown'&&(event.target as Element|null)?.closest?.('#stream-sound'))return;directorScroll.cancel();vetoFollowing('input-'+type)},{capture:true,passive:true});
window.addEventListener('keydown',event=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key)){directorScroll.cancel();vetoFollowing('input-key')}},true);
document.addEventListener?.('focusin',event=>{if((event.target as Element|null)?.closest?.('.grid-pager,#stream-playing-jump,#stream-audio-jump,#audio-resume,#watch-resume,#watch-start,#stream-sound'))return;directorScroll.cancel();vetoFollowing('input-focus')},true);
window.addEventListener('scroll',()=>{if(!directorScroll.ownsWindow())vetoFollowing('window-scroll-veto')},{passive:true});
$('room-timeline').addEventListener('scroll',()=>{if(!directorScroll.ownsElement())vetoFollowing('timeline-scroll-veto')},{passive:true});
document.addEventListener?.('visibilitychange',()=>{if(document.hidden)vetoFollowing('hidden-veto')});
type TranscriptSource={track?:MediaStreamTrack;startedAt:number;signal:AbortSignal};
const localScoreEvidence=createLocalScoreEvidence();

function scoreForEditorPost(post: EditorPost, snapshot: TranscriptEntry[]): string {
  const state = screenReading.state();
  const source = transcriptSource;
  if (!state.enabled || !source || source.signal.aborted || role !== 'host') return '';
  const cited: TranscriptEntry[] = [];
  for (const ref of post.evidence) {
    const entry = snapshot.find(e => e.id === ref.id && e.revision === ref.revision);
    if (!entry) return '';
    cited.push(entry);
  }
  const scope = {roomId, sourceKey, session, source, startedAt: source.startedAt};
  const positions = localScoreEvidence.positions(scope, cited);
  if (!positions) return '';
  return scoreLine(scoreSampleForEvent(state.history, Date.now(), source.startedAt, 'source', positions));
}

let transcriptActive=false,transcriptStarting=false;
type StoryOwner={roomId:string;sourceKey:string;privateKey:CryptoKey;token:string;invitation:string;expiresAt:number;deadlineMono:number};
let storyOwner:StoryOwner|undefined,chatRoomExpiresAt=0,chatRoomDeadlineMono=0;
function hostOwnerUnexpired(owner:StoryOwner){return Date.now()<owner.expiresAt&&performance.now()<owner.deadlineMono;}
function storyOwnerCurrent(owner=storyOwner){return !!owner&&storyOwner===owner&&hostOwnerUnexpired(owner);}
let hostRestore:Promise<void>|undefined,hostLeavePending=false;
const hostSocketOpen=()=>role==='host'&&ws?.readyState===WebSocket.OPEN;
const hostRecoveryDenied=(error:unknown)=>error instanceof RoomTicketError&&terminalRoomTicket(error)
 ? (error.code==='room-expired'?'expired':'denied') : undefined;
function endHostRecovery(text:string,reason:'expired'|'denied'|'exhausted'){
 // Cancel a pending ticket or welcome before it can re-enter an expired room.
 controller.abort();
 ws?.close();
 activeEngine()?.close();
 roomShell.hostRecovery(reason==='expired'?'expired':'denied');
 message(reason==='expired'?'This room has expired.':text,true);
}
const storyConnection=createStoryConnection({
 current:()=>!hostLeavePending&&!!storyOwner&&moments.active, connected:hostSocketOpen, hasParticipants:()=>peers.size>0,
 renew:renewStoryConnection,retryUntilExpiry:true,retryLocal:retryStoryRecording,terminal:hostRecoveryDenied,
 ended:(text,reason)=>{const page=currentPageConnection();if(reason==='expired'&&page){startLastingPageRenewal(page);return}storyOwner=undefined;moments.stop(text);endHostRecovery(text,reason)},
 status:(text,phase)=>{$('moments-connection').textContent=text;roomShell.hostRecovery(phase==='restored'?null:phase)},
});
let idleHostOwner:StoryOwner|undefined;
const idleHostConnection=createStoryConnection({
 current:()=>!hostLeavePending&&!!idleHostOwner,connected:hostSocketOpen,hasParticipants:()=>peers.size>0,renew:renewIdleHostConnection,
 retryUntilExpiry:true,maxAttempts:8,maxDelayMs:8000,terminal:hostRecoveryDenied,
 ended:(_text,reason)=>{const page=currentPageConnection();if(reason==='expired'&&page){startLastingPageRenewal(page);return}idleHostOwner=undefined;endHostRecovery('This browser no longer has access to host this room.',reason)},
 status:(_text,phase)=>roomShell.hostRecovery(phase==='restored'?null:phase),
});
function reconnectIdleHost(owner?:StoryOwner){
 if(pageRenewal)return;
 if(!idleHostOwner){
  if(!owner){
   if(!sourcePrivate||!roomId||!sourceKey||!token||!chatRoomExpiresAt)return;
   owner={roomId,sourceKey,privateKey:sourcePrivate,token,invitation:lastInvitation,expiresAt:chatRoomExpiresAt,deadlineMono:chatRoomDeadlineMono};
  }
  idleHostOwner=owner;
 }
 if(hostLeavePending)return;
 if(!idleHostConnection.active)idleHostConnection.start(idleHostOwner.expiresAt,idleHostOwner.deadlineMono);
 if(!hostRestore)idleHostConnection.lost();
}
function retryHostConnection(){
 if(hostRestore||hostLeavePending)return;
 if(idleHostOwner)idleHostConnection.retryNow();
 else if(storyOwner&&moments.active)storyConnection.retryNow();
}

let homepageCapture:MediaStream|undefined;
// Provenance belongs to the exact stream returned by the picker, never its clones.
const captureRequestStarts=new WeakMap<MediaStream,number>();
// What the host is sharing or last asked to share: a tab or screen, one of the device's cameras, or a video file
// played from the device (ADR-134).
let captureChoice:CaptureKind=displayPossible()||!cameraPossible()?'display':'camera';
const sourcePossible=(kind:CaptureKind)=>kind==='guest'?!!guestPick&&!!desk.streamOf(guestPick):kind==='camera'?cameraPossible():kind==='file'?filePossible():displayPossible();
// A camera's microphone is in the room with its loudspeaker, whoever's camera it is.
const cameraLike=()=>captureChoice==='camera'||(captureChoice==='guest'&&(guestPending??guestOnAir)?.kind==='camera');
const fileShare=createFileShare({
 input:()=>document.getElementById('file-choice') as HTMLInputElement|null,
 player:()=>document.getElementById('file-player') as HTMLVideoElement|null,
 createUrl:file=>URL.createObjectURL(file),revokeUrl:url=>URL.revokeObjectURL(url),
 shown:visible=>{document.getElementById('file-player-row')?.classList?.toggle('hidden',!visible)},
});
const handheld=()=>typeof matchMedia==='function'&&navigator.maxTouchPoints>0&&matchMedia('(pointer: coarse)').matches;
// The sources this browser can share, in the order they are offered: one menu on Home and one in the room (ADR-135).
const SOURCES:readonly CaptureKind[]=['display','camera','file'];
const possibleSources=()=>SOURCES.filter(kind=>sourcePossible(kind));
function chosenSource(id:'source-choice'|'entry-source'):CaptureKind{
 const value=(document.getElementById(id) as HTMLSelectElement|null)?.value,possible=possibleSources();
 return possible.find(kind=>kind===value)??(possible.includes(captureChoice)?captureChoice:possible[0]??'display');
}
function showSourceChoices(){
 const possible=possibleSources();
 for(const id of ['source-choice','entry-source'] as const){
  const menu=document.getElementById(id) as HTMLSelectElement|null;if(!menu||typeof menu.replaceChildren!=='function')continue;
  const chosen=chosenSource(id);
  menu.replaceChildren(...possible.map(kind=>{const entry=document.createElement('option');entry.value=kind;entry.textContent=sourceName(kind);return entry}));
  if(possible.length)menu.value=chosen;
  // One source needs no menu.
  menu.hidden=possible.length<2;
 }
 showEntrySource();
}
function showEntrySource(){const start=document.getElementById('share-create');if(start&&possibleSources().length)start.textContent=sourceStart(chosenSource('entry-source'))}
const cameraValues=()=>[...((document.getElementById('camera-choice') as HTMLSelectElement|null)?.options??[])].map(option=>option.value);
// Keep the accepted camera separate from a pending menu choice.
let activeCamera: {choice: string; settings?: MediaTrackSettings} = {choice:''};
const nextActiveCamera=()=>nextCamera(cameraValues(),activeCamera.choice,activeCamera.settings);
let cameraChoicesShown='';
// The camera menu's entries as last drawn, for the desk. Until then: what the menu starts with on this kind of device.
let cameraChoiceList:CameraOption[]|undefined;
async function showCameraChoices(){
 const menu=document.getElementById('camera-choice') as HTMLSelectElement|null;if(!menu)return;
 if(typeof menu.replaceChildren!=='function')return;
 const options=await listCameras(navigator.mediaDevices,handheld()),shown=JSON.stringify(options),chosen=menu.value;
 if(shown===cameraChoicesShown)return;
 menu.replaceChildren(...options.map(option=>{const entry=document.createElement('option');entry.value=option.value;entry.textContent=option.label;return entry}));
 if(options.some(option=>option.value===chosen))menu.value=chosen;
 cameraChoicesShown=shown;
 cameraChoiceList=options;
 // The desk has one tile for each camera.
 if(moments.active)renderClips();
}
async function chooseTimedMomentsCapture(kind:CaptureKind=captureChoice){
 const start=performance.now();
 const stream=kind==='guest'?guestCapture():kind==='camera'
  ?await chooseCamera(navigator.mediaDevices,parseCameraChoice((document.getElementById('camera-choice') as HTMLSelectElement|null)?.value),15)
  :kind==='file'?await fileShare.choose()
  :await navigator.mediaDevices.getDisplayMedia(displayCaptureOptions(15));
 captureRequestStarts.set(stream,start);
 // A browser names its cameras only once one has been allowed.
 if(kind==='camera')void showCameraChoices();
 return stream;
}
const captureEarliest=(stream:MediaStream)=>captureRequestStarts.get(stream);
// Screen/window system audio can include this page's own output. Keep the
// monitor disabled until a capture is positively identified as a browser tab.
let hostMonitorAllowed=false,hostMonitorStream:MediaStream|undefined;
function hostMonitorSafe(){if(role!=='host')return true;if(!hostMonitorAllowed||!hostMonitorStream)return false;const track=hostMonitorStream.getVideoTracks()[0];return !!track&&(track.readyState==='ended'||(track.readyState==='live'&&hostMonitorSupported(hostMonitorStream)))}
function checkHostCapture(stream:MediaStream){
 hostMonitorStream=stream;hostMonitorAllowed=stream.getVideoTracks()[0]?.readyState==='live'&&hostMonitorSupported(stream);
 if(roomProfile!==CHAT_ROOM_PROFILE&&!hostMonitorAllowed)setStreamSound(false);
 return stream;
}
async function selectMomentsCapture(signal:AbortSignal){
 const selected=homepageCapture;homepageCapture=undefined;
 const choosingFile=!selected&&captureChoice==='file';
 const cancelFile=()=>fileShare.release();
 if(choosingFile)signal.addEventListener('abort',cancelFile,{once:true});
 try{return checkHostCapture(selected??await chooseTimedMomentsCapture());}
 finally{if(choosingFile)signal.removeEventListener('abort',cancelFile);}
}
let captureEndedKind:'video'|'error'|undefined;
const captureHealth = createCaptureHealthMonitor((state, text) => {
  const line = $('capture-health');
  if (line && line.textContent !== text) line.textContent = text;
  if (line) line.hidden = !text;
  (window as Window & {sameEndCaptureHealth?: CaptureHealth}).sameEndCaptureHealth = state;
});
const clipPictureRate=createClipPictureRate(edgeConfig.renditions.video360.bitsPerSecond);
const picturePublishers:Parameters<typeof startDualPicturePublisher>[2]={
  start:startPublisher,
  observe:(part,signal)=>edgeCapture.observe(part,signal),finish:signal=>edgeCapture.finish(signal),
  addLive:p=>clipPictureRate.add(p),removeLive:p=>clipPictureRate.remove(p),syncLive:p=>clipPictureRate.sync(p),
  liveFailed:()=>roomShell.captureNotice('Live picture stopped. Your clips can continue; start sharing again to restore the live picture.')
};
async function startClipPublisher(stream: MediaStream, options: PublisherOptions, selection:AbortSignal, draft=false) {
  const picture=edgeConfig.renditions.video360;
  const nominal:PublisherOptions={...options,width:picture.width,height:picture.height,videoBitrate:picture.bitsPerSecond,
    fragmentSeconds:edgeConfig.fragmentSeconds,onAudioPacket:captureHealth.packetObserver(options.signal),
    onVideoSample(sample){
      const capture=hostProgrammeEvents;
      if(capture&&!capture.signal.aborted){
       const at=performance.now();
       capture.picture.sample(sample,at,scoreWatchOn);
       if(programmeEventsCurrent(capture))screenReading.progress(at);
      }
    }};
  if(role==='host'&&edgeRoom&&(draft||captureChoice==='display')){
    // A replay title can establish football after the tab has started.
    // Measure the two clock bounds at startup. Only football can request the copy.
    const timeLive=!draft&&captureChoice==='display';
    // The separate live encoder keeps its existing settings.
    if(timeLive)nominal.preciseClipTiming=true;
    return startDualPicturePublisher(stream,nominal,timeLive?{...picturePublishers,liveNow:()=>performance.now()}:picturePublishers,selection);
  }
  return startPublisher(stream,{...nominal,onObject:async part=>{await options.onObject(part);edgeCapture.observe(part,options.signal)}});
}
// Clips are highlights that follow the words, and nothing is cut from an advertising break (ADR-072).
// With the setting on, football's corroborating sound is the crowd heard in the pauses of the commentary (ADR-131).
// It only corroborates: clips, pictures and the hurry of the writing stay with the listener below.
const crowdBedCorroborates=()=>highlights.crowdBed===true&&footballEventProfile();
const crowdBed=createCrowdBed({onEvent:event=>{
 if(crowdBedCorroborates()&&transcriptSource)programmeAudioObservation(transcriptSource,{kind:'crowd',startMs:event.startMs,endMs:event.endMs});
}});
// The crowd, the commentator's voice and the whistle, heard on this laptop, ask for a clip and hurry the writing.
// In a film or drama the words are dialogue: sport words are not cues, and only a long, strong rise in the sound is (ADR-080).
const excitement=createAudioExcitement({onEvent:event=>{
 if(dramaProfile()&&!dramaSoundCue(event))return;
 if(transcriptSource&&!crowdBedCorroborates())programmeAudioObservation(transcriptSource,{kind:'crowd',startMs:event.startMs,endMs:event.endMs});
 if(programmeAdActive())return;
 if(!footballMoments())programmeStillCapture.noteMoment();
 if(!footballEventProfile())moments.observeExcitement(event.startMs,event.endMs);
 commentaryController.hurry();
}});
function changeStorySource(source?: TranscriptSource) {
 captureHealth.sourceChanged('host', source);
 if (!source) {
  sharedTabSound.detach('story');
  hostSoundIntent.cancel();
 }
 momentsSourceNote.sourceChanged(!!source);
 renditionController.resetSource();
 hostRenditionAudioGate.reset();
 const sound = $('moments-audio-status');
 if (sound) {
  let description = '';
  if (source && captureChoice !== 'display') {
   description = !source.track ? captureWords(captureChoice).soundless : captureChoice === 'guest'
    ? 'Sharing a guest’s picture and sound with the room.' : captureChoice === 'camera'
    ? 'Sharing camera picture and microphone sound with the room.'
    : 'Sharing the picture and sound from your video file.';
  } else if (source?.track) {
   description = hostMonitorAllowed
    ? 'Browser tab selected. Posts are prepared from the shared picture and sound.'
    : 'Local sound is available when sharing a browser tab. Screen and window sharing continue for other people without local sound.';
  } else if (source) {
   description = 'Video is sharing without sound. Stop sharing and choose a tab with Share tab audio to include sound.';
  }
  sound.textContent = description;
 }
 roomShell.captureNotice(source && !source.track
  ? captureChoice==='display'?'Sharing video without sound. To include sound, stop and share a tab with audio.':captureWords(captureChoice).soundless : '');
 changeTranscriptSource(source);
 if(source&&$<HTMLInputElement>('clip-still-opt-in').checked)programmeStillCapture.start(screenReadingTrack,source);
 else programmeStillCapture.stop();
 if (!source) {
  screenReadingTrack = undefined;
  dramaScreen.stop();
  screenReading.enable(false);
  $<HTMLInputElement>('moments-source-note').disabled = false;
  const owner=storyOwner;
  storyConnection.stop();
  storyOwner=undefined;
  if(owner&&(hostRestore||(!hostSocketOpen()&&!leaving&&!controller.signal.aborted)))reconnectIdleHost(owner);
  else if(owner&&!hostOwnerUnexpired(owner)&&!leaving&&!hostLeavePending)endHostRecovery('This room has expired.','expired');
  else if(hostSocketOpen())roomShell.hostRecovery(null);
 }
}
function startBreakAudio(recording:CaptureRecording){
 activeRecordingId=recording.recordingId;audioInterrupted=false;captureAudioFailure=undefined;
 const room=liveAudioRoom;
 if(!room||transcriptSource?.track?.readyState!=='live')return;
 try{room.beginCapture(recording.recordingId)}catch{return;}
 activeCaptureRoom=room;
 const tap=new StreamingAudioRemux({onObject:async object=>{
  if(activeRecordingId!==recording.recordingId||liveAudioRoom!==room)throw Error('Audio capture interrupted');
  await room.publish(object);
 }});
 void tap.whenSettled().then(result=>{
  if((result.state==='failed'||result.state==='skipped')&&activeRecordingId===recording.recordingId&&activeCaptureRoom===room){
   audioInterrupted=true;captureAudioFailure=(result.detail||'The room sound stopped').slice(0,160);
   if(room.sourceCaptureId()===recording.recordingId)void room.finish('error').catch(()=>{});
   renderProgramme();
  }
 });
 return tap;
}
function finishBreakAudio(id:string,reason:'ended'|'error'){
 if(activeRecordingId!==id)return;
 activeRecordingId=undefined;
 const room=activeCaptureRoom;activeCaptureRoom=undefined;
 if(!room)return;
 if(reason==='error')audioInterrupted=true;
 void finishProgrammeAudioCapture(room,id,reason,audioSlot).catch(()=>{
  if(room.sourceCaptureId()===id){audioInterrupted=true;renderProgramme();}
 });
}
const hostSharing=createHostSharingState();
const moments=createClipContextMoments({
 liveGoalSource:selection=>{
   const clock=livePictureClock(selection);
   if(clock&&role==='host'&&captureChoice==='display'&&footballEventProfile())return edgeRoom?.localGoalSource(clock);
 },
 fusedGoals:footballEventProfile,chanceCues:footballMoments,spokenCues:()=>!dramaProfile()&&(!highlights.enabled||footballEventProfile()||programmeListing.profile()==='boxing'),eventPadding:(start,end)=>dramaProfile()?dramaScreen.padding(start,end):undefined,pacing:highlights.enabled?highlightPacing(highlights,()=>true,{suppressed:programmeAdActive,blocked:programmeAdOverlaps}):{...RICHER_PACING,suppressed:programmeAdActive,blocked:programmeAdOverlaps},retainedFragment:()=>editorClipSource?.retry(),retainScoreContext:scoreWatchOn,retainEditorContext:()=>!!editorClipSource&&sparseNonFootballWriting()&&$<HTMLInputElement>('commentary-opt-in').checked,captureEnded:kind=>{if(kind==='video')hostSharing.set(roomId,'stopped');captureEndedKind=kind;renderClips()},captureEarliest,captureWords:()=>captureWords(captureChoice),captureAccepted:stream=>{
 captureEndedKind=undefined;
 hostSharing.set(roomId,'active');
 const sourceMenu=document.getElementById('source-choice') as HTMLSelectElement|null;
 if(sourceMenu&&captureChoice!=='guest')sourceMenu.value=captureChoice;
 if(captureChoice==='guest'&&guestPending){guestOnAir={peer:guestPending.peer,kind:guestPending.kind};guestPending=undefined;deskOpen=guestOnAir.peer}
 if(captureChoice==='camera'){
  const track=stream.getVideoTracks()[0];
  activeCamera={choice:(document.getElementById('camera-choice') as HTMLSelectElement|null)?.value??'',settings:track?.getSettings?.()};
 }
 // The host may already have enabled the room loudspeaker during a previous share.
 if(cameraLike())edgePlayer?.mute();
 sharedTabSound.attach('story',stream);
 roomShell.captureNotice(stream.getAudioTracks().length?'':captureWords(captureChoice).soundless);
 renderClips();screenReading.enable(false);
 // A camera's picture has no scoreboard to read.
 screenReadingTrack=cameraLike()?undefined:stream.getVideoTracks()[0];syncScreenReading();
},recordingStarted:startBreakAudio,recordingClock:recording=>{recordingClocks.set(recording.recordingId,recording);while(recordingClocks.size>64)recordingClocks.delete(recordingClocks.keys().next().value!)},recordingEnded:finishBreakAudio,choose:selectMomentsCapture,publisher:startClipPublisher,publish:(caption,objects,duration,signal,context,stillCurrent)=>{const owner=storyOwner;return publishClip(caption,objects,duration,signal,()=>storyOwnerCurrent(owner)&&(!context?.eventCurrent||context.eventCurrent())&&(!stillCurrent||stillCurrent()),context)},capacity:()=>({used:clips.used,count:clips.list().length,busy:clips.busy}),current:storyOwnerCurrent,ready:matchCurrent,sourceChanged:changeStorySource,changed:text=>{const e=$('moments-status');if(e)e.textContent=text;if(role==='host'&&!moments.active&&!captureEndedKind)roomShell.captureNotice(text);renderClips()}});

function showHostLadderOption(){
 const allowed=role==='host'&&!!config?.mediaLadder;
 for(const id of ['cloud-ladder-option','cloud-ladder-explanation'])$(id).hidden=!allowed;
}

const homepageSourceNote=bindSourceNote($<HTMLInputElement>('homepage-source-note'),$('homepage-source-note-help'));
const momentsSourceNote=bindSourceNote($<HTMLInputElement>('moments-source-note'),$('moments-source-note-help'));

let priorListingPosts = new Set<string>();
let programmeChatChangedAt=-Infinity;
function resetProgrammeStillContext(){
 programmeStillContextSince=performance.now();
 programmeStillCapture.resetContext();
}
function resetListingEditor(){
 programmeChatChangedAt=performance.now();
 transcriptPublisher.resetContext();
 excitement.reset();crowdBed.reset();
 // Retire the old event queue and pending OCR before evaluating the new subject.
 setProgrammeEventSource(transcriptSource,true);
 screenReading.enable(false);
 localScoreEvidence.clearIntervals();
 pendingSpeechCaptions.clear();
 clipCaptionController.resetSource();
 resetProgrammeStillContext();
 resetScoreSelection();
 transcriptEventSelection.cancel();
 moments.resetTranscriptContext();
 renderRoomProgramme();
 priorListingPosts = new Set(commentary.list().map(entry=>entry.id));
 commentaryController.resetSource();
 reportDesk.resetSource();
 editorClipSource?.clear();
 dramaScreen.stop();
 syncScreenReading();
}
let programmeListingStorage:Storage|undefined;try{programmeListingStorage=sessionStorage}catch{}
const programmeListing=createProgrammeListingController({
 scope:()=>role==='host'&&sourcePrivate&&joinedRoom?.roomId===roomId&&joinedRoom?.sourceKey===sourceKey&&chatRoomDeadlineMono>performance.now()?{roomId,sourceKey,expiresAt:chatRoomExpiresAt,roomTitle:reportRoomName}:null,
 storage:programmeListingStorage,onChange:resetListingEditor,onEnriched:renderRoomProgramme,
 lookup:async(query,signal)=>{const {response,data}=await roomRequest('/api/programme-listing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({roomId,hostToken:token,query})},signal);if(!response.ok)throw Error('Listing search unavailable');return data;}
});
function renderRoomProgramme(){
 const field=$('room-programme-context');
 if(!field)return;
 field.hidden=role!=='host'||roomProfile!==CHAT_ROOM_PROFILE;
 if(field.hidden){field.textContent='';return;}
 const subject=programmeListing.active();
 const label=subject?[subject.title,subject.episode,subject.date?.length===4?subject.date:undefined,subject.competition].filter(Boolean).join(' · '):'';
 field.hidden=!label;
 if(field.textContent!==label)field.textContent=label;
 field.dataset.enriched=String(programmeListing.enriched());
}

let transcriptSource:TranscriptSource|undefined,transcriptGeneration=0;
let transcriptAbortCleanup:(()=>void)|undefined,transcriptActivityStatus='',transcriptPublicationStatus='';
const transcriptLifetime=createTranscriptLifetime();
function transcriptEnabled(){return !!$<HTMLInputElement>('transcript-opt-in')?.checked}
// A host can change either default before capture or while the tab is shared.
function hostPreference(control:string){
 try{return localStorage.getItem('same-end-'+control)!=='off'}catch{return true}
}
function rememberHostPreference(control:string,on:boolean){
 try{localStorage.setItem('same-end-'+control,on?'on':'off')}catch{/* Keep the choice for this page. */}
}
let hostedSpeechPreferred=hostPreference('hosted-transcription');
function hostedTranscriptionEndpoint(){return programmeTranscriptionConfig(config?.transcription,config?.commentary?.url,location.origin)}
function showHostedTranscriptionChoice(){
 const available=!!hostedTranscriptionEndpoint();
 for(const scope of ['entry-hosted-transcription','hosted-transcription']){
  const entry=document.getElementById(scope) as HTMLInputElement|null;
  const label=document.getElementById(scope+'-option'), note=document.getElementById(scope+'-note');
  if(!entry||!label||!note)continue;
  label.hidden=note.hidden=!available;
  entry.disabled=!available;
  entry.checked=available&&hostedSpeechPreferred&&(scope==='entry-hosted-transcription'||role==='host');
 }
}
// The sound the hosted recogniser may be given: a confirmed browser tab, or a video file the host is playing to the
// room as a stand-in for a live programme (owner decision, 7 December 2026; ADR-134), or a guest's source while the
// host has an eligible source on air, which the guest agreed to by asking (ADR-137).
// Hosted transcription excludes screen and window sound from either browser and sound from the host's camera.
function hostedSoundSource(capture:MediaStream){
 if(captureChoice==='guest')return !!guestOnAir&&capture===guestCaptureStream&&desk.allowsHostedTranscription(guestOnAir.peer);
 return hostMonitorSupported(capture)||(captureChoice==='file'&&fileShare.shares(capture));
}
function hostedTranscriptionFor(source:TranscriptSource){
 const endpoint=hostedTranscriptionEndpoint(), capture=hostMonitorStream;
 if(!endpoint||role!=='host'||leaving||!hostedSpeechPreferred||!roomId||!token||!sourceKey||
    !capture||!hostedSoundSource(capture)||capture.getVideoTracks()[0]?.readyState!=='live'||
    !source.track||!capture.getAudioTracks().some(track=>track===source.track))return;
 const host={roomId,sourceKey,token}, request=requestProgrammeSpeech(endpoint,host,randomKey);
 return (pcm:Float32Array,signal:AbortSignal)=>{
  if(leaving||role!=='host'||!hostedSpeechPreferred||roomId!==host.roomId||
     sourceKey!==host.sourceKey||token!==host.token||source!==transcriptSource||source.signal.aborted||
     hostMonitorStream!==capture||!hostedSoundSource(capture)||capture.getVideoTracks()[0]?.readyState!=='live'||
     source.track?.readyState!=='live')
   return Promise.reject(new DOMException('The shared tab changed.','AbortError'));
  return request(pcm,signal);
 };
}
// Clip captions also transcribe sound. Tie them to the live source, and never read a camera microphone.
function cameraSafeSpeechSource(source?:TranscriptSource){return captureChoice!=='camera'&&!!source&&source===transcriptSource&&!source.signal.aborted}
function speechWanted(){return captureChoice!=='camera'&&(transcriptEnabled()||$<HTMLInputElement>('clip-caption-opt-in').checked)}
const speechReadiness=createSourceSpeechReadiness<TranscriptSource>({
 wanted:speechWanted,current:source=>role==='host'&&cameraSafeSpeechSource(source)&&roomProfile===CHAT_ROOM_PROFILE,
 supported:localTranscriberSupported,prepared:localTranscriberPrepared,
 prepare:(signal,onProgress)=>prepareLocalTranscriber({signal,onProgress}),
 status:text=>{if(!transcriptStarting&&!transcriptActive)transcriptStatus(text)},
 ready:source=>{
  if(transcriptEnabled()&&!transcriptActive&&!transcriptStarting)void startTranscript(source);
  if(cameraSafeSpeechSource(source)&&$<HTMLInputElement>('clip-caption-opt-in').checked){
   const latest=clips.list().filter(c=>pendingSpeechCaptions.get(c.clipId)?.source===source).at(-1);
   if(latest&&!clipCaptions.list().some(c=>c.clipId===latest.clipId))clipCaptionController.enqueue(latest,pendingSpeechCaptions.get(latest.clipId)?.focus);
  }
 }
});
function prepareSourceSpeech(source?:TranscriptSource){
 if(source&&captureChoice!=='camera'&&transcriptEnabled()&&!transcriptStarting&&!transcriptActive&&hostedTranscriptionFor(source))
  void startTranscript(source);
 speechReadiness.update(cameraSafeSpeechSource(source)?source:undefined);
}
function changeTranscriptSource(source?:TranscriptSource){
 programmeStillCapture.clearSpeech();
 pendingSpeechCaptions.clear();clipCaptionController.resetSource();visualReadingPolicy.reset();
 if(source?.signal!==transcriptSource?.signal)programmeListing.resetSpeech();
 setProgrammeEventSource(source);transcriptSource=source;stopTranscript();prepareSourceSpeech(source);
 renderRoomProgramme();
 if(source&&captureChoice==='camera')transcriptStatus('Transcription is off while a camera is shared.');
 else if(!source&&transcriptEnabled())transcriptStatus('Transcription stopped when screen sharing stopped.');
}
function enableHostEnrichment(){
 if(role!=='host')return;
 clipStillController.enable($<HTMLInputElement>('clip-still-opt-in').checked);
 audioController.enable($<HTMLInputElement>('clip-audio-opt-in').checked);
 clipCaptionController.enable($<HTMLInputElement>('clip-caption-opt-in').checked);
 commentaryController.enable($<HTMLInputElement>('commentary-opt-in').checked);reportDesk.enable($<HTMLInputElement>('commentary-opt-in').checked);
 resetScoreSelection();
 transcriptEventSelection.cancel();
 moments.resetTranscriptContext();
 renderRoomProgramme();
 syncScreenReading();
}

function stopTranscript(){programmeStillCapture.clearSpeech();editorClipSource?.clear();editorClipSource=undefined;localScoreEvidence.clear();transcriptEventSelection.cancel();moments.resetTranscriptContext();transcriptGeneration++;transcriptAbortCleanup?.();transcriptAbortCleanup=undefined;transcriptPublisher.stop();roomMessages.discardTranscripts({preserveCorrections:true});transcriptPublicationStatus='';transcriptActive=false;transcriptStarting=false;commentaryController.resetSource();transcriptLifetime.stop()}
async function startTranscript(source:TranscriptSource){
 stopTranscript();
 const generation=transcriptGeneration,roomSession=session;
 if(captureChoice==='camera'){transcriptStatus('Transcription is off while a camera is shared.');return}
 if(!transcriptEnabled()||role!=='host'||!source.track){transcriptStatus(source.track?'Automatic transcription is off.':'No shared audio was selected; clips can continue.');return}
 if(source.signal.aborted)return;
 const hosted=hostedTranscriptionFor(source);
 if(hosted?!speechCaptureSupported():!localTranscriberSupported()){
  transcriptStatus('Transcription is unavailable in this browser. Clips can continue.');return;
 }
 if(!hosted&&!localTranscriberPrepared()){speechReadiness.update(source);return}
 const current=()=>generation===transcriptGeneration&&session===roomSession&&transcriptEnabled()&&!source.signal.aborted;
 const scoreScope={roomId,sourceKey,session:roomSession,source,startedAt:source.startedAt};localScoreEvidence.begin(scoreScope);
 const cueContext=createTranscriptCueContext();let cueContinuity:number|undefined;
 const selectionContext=(recordingId:string, enabled:()=>boolean)=>({roomId,sourceKey,recordingId,current:enabled,
  subject:(id:string)=>transcripts.list().find(t=>t.id===id),position:(id:string)=>programmePositions.get('transcript',id),
  retained:(id:string,start:number,end:number)=>moments.retainsEvent(id,start,end),now:()=>Date.now()});
 if(config.commentary?.editor===1)editorClipSource=createEditorClipSource({
  context:recordingId=>selectionContext(recordingId,()=>current()&&activeRecordingId===recordingId&&!!config.commentary?.available&&$<HTMLInputElement>('commentary-opt-in').checked),
  standing:post=>post.roomId===roomId&&post.sourceKey===sourceKey&&commentary.list().some(entry=>entry.signature===post.signature),
  sparseNonFootball:sparseNonFootballWriting,
  offer:(event,valid,post)=>(!footballMoments()||event.evidence.some(e=>isFootballMomentCue(e.quote)))&&
    moments.offerEvent(event,valid,highlights.enabled&&!footballEventProfile()&&post.kind==='key-moment'&&post.significance===3),
 });
 const sourceEnded=()=>{if(generation===transcriptGeneration&&session===roomSession){stopTranscript();transcriptStatus('Transcription stopped when the shared source ended.')}};
 source.signal.addEventListener('abort',sourceEnded,{once:true});
 transcriptAbortCleanup=()=>source.signal.removeEventListener('abort',sourceEnded);
 transcriptStarting=true;
 transcriptPublisher.start({
  current,
  publish:async(text,start,end,stillCurrent,concern,window)=>{
   const id=activeRecordingId,clock=id&&recordingClocks.get(id);
   const entry=await transcripts.publish(text,start,end,stillCurrent,concern);
   if(!entry||!stillCurrent()||!current())return;
   if(window?.timing==='window')return;
   localScoreEvidence.record(scoreScope,entry);
   if(!id||!clock||clock.sourceMonoMs!==source.startedAt)return;
   const offset=clock.sourceMonoMs-(clock.originEarliestMonoMs+clock.originLatestMonoMs)/2;
   const uncertainty=Math.min(10000,Math.max(1,Math.ceil((clock.originLatestMonoMs-clock.originEarliestMonoMs)/2)+1000));
   const position=await programmePositions.publish('transcript',entry.id,{recordingId:id,startMs:Math.round(offset+entry.startMs),endMs:Math.round(offset+entry.endMs),precision:'estimated',uncertaintyMs:uncertainty},source.signal,stillCurrent).catch(()=>undefined);
   if(position)return {entry,position,id};
  },
  published:(value,window,validWindow)=>{
   const item=value as {entry:import('./transcript-room').TranscriptEntry;position:import('./programme-position').ProgrammePosition;id:string};
   if(!item?.entry||!item.position)return;
   const enabled=()=>current()&&validWindow()&&!!config.commentary?.available&&$<HTMLInputElement>('commentary-opt-in').checked&&activeRecordingId===item.id&&!source.signal.aborted;
   if(!enabled())return;
   if(editorClipSource){editorClipSource.observe({entry:item.entry,position:item.position,window},validWindow);return}
   const ctx=selectionContext(item.id,enabled);
   void transcriptEventSelection.select([{entry:item.entry,position:item.position,window}],ctx,async(_input,signal,stillValid,onDispatch)=>{
    const requestId=randomKey();
    const response=await aiRequests.request({purpose:'event-selection',roomId:item.entry.roomId,sourceKey:item.entry.sourceKey,requestId,transcripts:[item.entry]},signal,'event-selection',stillValid,{onDispatch}) as {requestId?:unknown;result?:unknown};
    if(!response||response.requestId!==requestId||Object.keys(response).sort().join(',')!=='requestId,result')throw Error('Invalid event response');
    return response.result;
   },source.signal).then(event=>{
    if(!event||event.kind==='goal-like'&&footballEventProfile()||footballMoments()&&!event.evidence.some(e=>isFootballMomentCue(e.quote)))return;
    const eventCurrent=()=>{try{return enabled()&&event.evidence.every(e=>{const t=ctx.subject(e.id),p=ctx.position(e.id);const now=Date.now();return !!t&&t.roomId===ctx.roomId&&t.sourceKey===ctx.sourceKey&&t.revision===e.revision&&t.signature===e.transcriptSignature&&!!p&&p.roomId===ctx.roomId&&p.sourceKey===ctx.sourceKey&&p.recordingId===event.recordingId&&p.subject.kind==='transcript'&&p.subject.id===e.id&&p.subject.signature===e.transcriptSignature&&p.expiresAtMs>now&&p.signature===e.positionSignature})&&ctx.retained(event.recordingId,event.startMs-event.uncertaintyMs,event.endMs+event.uncertaintyMs)}catch{return false}};
    if(!eventCurrent()||!moments.offerEvent(event,eventCurrent))transcriptStatus('The suggested audio moment is no longer available.');
   }).catch(error=>{if(enabled()&&!source.signal.aborted&&error?.message!=='Selection busy'&&error?.message!=='Selection cancelled')transcriptStatus('A suggested audio moment was unavailable; transcription continues.')});
  },
  status:text=>{if(current()){transcriptPublicationStatus=text;renderTranscriptStatus()}}
 });
 try{
  excitement.reset();crowdBed.reset();
  await transcriptLifetime.start(source.signal,signal=>createLocalTranscriber({
   track:source.track!,sourceStartedAt:source.startedAt,signal,hosted,speechHints:programmeListing.speechHints,
   onPcm(block,startMs){
    if(!current()||source.startedAt+startMs<programmeChatChangedAt)return;
    excitement.push(block,startMs);
    if(crowdBedCorroborates())crowdBed.push(block,startMs);
   },
   onSegment(s,evidence){
    if(!current()||source.startedAt+(evidence?.startMs??s.startMs)<programmeChatChangedAt)return;
    const cue=cueContext.observe(evidence);
    if(evidence&&(!cue.usable||evidence.timing==='window'))programmeStillCapture.discardSpeech(evidence.startMs,evidence.endMs);
    if(cue.reset){
     if(!cue.usable||cueContinuity!==undefined&&cueContinuity!==evidence?.continuity)transcriptPublisher.invalidateEvidence();
     moments.resetTranscriptContext();
    }
    cueContinuity=cue.usable?evidence?.continuity:undefined;
    if(cue.usable){
     // Keep the current capture, recorder and Editor history when its sport becomes known.
     // The deciding words may themselves describe a goal.
     if(evidence&&programmeListing.hear(s.text,source.startedAt+evidence.startMs)){
      hostProgrammeEvents?.detector.resetFootball(true);
      renderRoomProgramme();
      syncScreenReading();
     }
     programmeAudioObservation(source,{kind:'asr',...s,...(evidence?.timing==='window'?{coarse:true}:{})});
     moments.observeTranscript({id:`${generation}:${s.startMs}:${s.endMs}`,...s});
    }
    transcriptPublisher.enqueue(s,evidence);
   },
   onState(state){
    if(generation!==transcriptGeneration||session!==roomSession)return;
    if(state==='behind'||state==='incomplete'||state==='fallback-unavailable'){
     transcriptPublisher.invalidateEvidence();cueContext.reset();cueContinuity=undefined;moments.resetTranscriptContext();
    }
    if(state==='listening'||state==='hosted-ready')transcriptActive=true;
    const text:Record<string,string>={
     behind:'Transcription fell behind and some shared audio was skipped. It is continuing.',
     incomplete:'Some speech could not be timed and was left out. Transcription is continuing.',
     'timing-adjusted':'Some word times were trimmed to the shared audio window. Transcription is continuing.',
     listening:'Transcribing shared audio locally in English.',
     'hosted-ready':'Ready to transcribe shared programme sound with OpenAI.',
     hosted:'Transcribing shared programme sound with OpenAI.',
     'local-fallback':'OpenAI transcription is unavailable. Transcribing shared audio on this device.',
     'fallback-preparing':'OpenAI transcription is unavailable. Waiting briefly for this device’s English model.',
     'fallback-unavailable':'This device could not transcribe some shared audio while OpenAI was unavailable. Clips can continue.',
    };
    transcriptStatus(text[state]??'Preparing transcription.');
   },
   onError(){
    if(generation!==transcriptGeneration||session!==roomSession)return;
    stopTranscript();transcriptStatus('Transcription stopped after an error. Clips can continue.');
   },
  }));
 }catch{
  if(generation===transcriptGeneration&&session===roomSession){stopTranscript();transcriptStatus('Transcription could not start. Clips can continue.')}
 }finally{if(generation===transcriptGeneration&&session===roomSession)transcriptStarting=false}
}
function transcriptStatus(text:string){transcriptActivityStatus=text;renderTranscriptStatus()}
function renderTranscriptStatus(){const el=$('transcript-status');if(el)el.textContent=transcriptActivityStatus+(transcriptActive&&transcriptPublicationStatus?' '+transcriptPublicationStatus:'')}
function stopWatching(){
 automaticFollowing.veto();director.reset();followingDiagnostic(()=>{if(config?.testMode)lastDirectorReason='watch-stop'});
 if(audioPlayer.origin==='auto')audioPlayer.stop();
 $<HTMLInputElement>('stream-video-auto').checked=false;
 viewer.stop();if(programmeVideoToken)programme.clearVisual(programmeVideoToken);traceFollowing('watch-stop');
 clipStage.park();
}
function startStreamWatching(){
 automaticFollowing.update(false);director.veto();
 if(!role||roomProfile!==CHAT_ROOM_PROFILE)return;
 $<HTMLInputElement>('stream-video-auto').checked=true;
 if(viewer.enabled)viewer.observe();else viewer.start('highlights');
 refreshAutomaticAnchoring();traceFollowing('watch-start');

 if(!allClips().length)streamStatus('');
 renderStreamControls();
}
function clearClipPlayer(){stopWatching()}
function cancelClipOperation(keepMoments=false){renditionController.resetSource();if(!keepMoments)moments.stop();clipStillController.resetSource();clipCaptionController.resetSource();audioController.resetSource();stopTranscript();captureRequest++}
function clipNotice(text:string){const e=$('clip-status');if(e)e.textContent=text}
function renderClipContext(){
 const panel=$('clip-context'),selection=viewer.selection,card=selection&&clipOwner(selection.clipId)?.card;
 if(!panel)return;panel.classList.toggle('hidden',!card);if(!card){for(const id of ['clip-context-heading','clip-context-caption','clip-context-original','clip-context-time','clip-context-source'])$(id).textContent='';return}
 const description=captionFor(card);const text=clipPresentation(card,description?.text,!!selection?.replayId);
 const original=$('clip-context-original');original.classList.toggle('hidden',text.caption===text.original);original.textContent=text.caption===text.original?'':`Sharer’s original caption: ${text.original}`;
 $('clip-context-heading').textContent=text.heading;$('clip-context-caption').textContent=text.caption;$('clip-context-time').textContent=text.timing;$('clip-context-source').textContent=text.provenance;
}
function adaptStreamMedia(){ /* Feed preparation never starts a player. */ }
function renderClips(){
 if(audioRestoreRender){audioRestoreRender();return}
 queueManifestScan();
 refreshAutomaticAnchoring();directorScroll.layout(writeClips);
}
function writeClips(){
 socialAudioPreparation.observe();
 const captureStats=moments.stats();
 roomShell.hostCapture({
  host:role==='host'&&roomProfile===CHAT_ROOM_PROFILE,
  active:moments.active,
  picker:captureStats.picker,
  unavailable:!matchCurrent()||!moments.canStart()||clips.busy,
  ended:captureEndedKind,
  source:{tab:displayPossible(),camera:cameraPossible(),file:filePossible(),current:captureChoice,selected:chosenSource('source-choice'),switching:!!sourceSwitch,
   flip:nextActiveCamera()!==undefined},
  desk:!!hostDesk,guests:hostDesk?deskGuests().length:0,
 });
 syncGuestAir();renderGuestOffer();
 {
  const guests=hostDesk?deskGuests():[],sharingNow=moments.active&&!captureStats.picker||!!sourceSwitch;
  hostDesk?.update(sharingNow||guests.length?deskTiles({tab:displayPossible(),camera:cameraPossible(),file:filePossible(),
   cameras:cameraChoiceList??cameraOptions([],handheld()),current:captureChoice,activeCamera,own:sharingNow,guests}):[],!!sourceSwitch);
  renderDeskNext(guests);
  if(hostDesk&&moments.active&&captureChoice==='guest'&&guestOnAir&&!sourceSwitch&&!captureStats.picker)$('capture-bar-label').textContent=`On air: ${guestName(guestOnAir.peer)}’s ${deskKindWords(guestOnAir.kind)}`;
 }
 // The player is let go when a file is no longer being played to the room, or offered to the host.
 {const offer=desk.guest();fileShare.sync(moments.active&&captureChoice==='file'||(offer.kind==='file'&&offer.phase!=='idle'));}
 renderClipContext();const visibleCards=clips.list();lastClipCount=visibleCards.length;pictures.refresh();programmePictures.refresh();
 const cancelDownload=$('clip-download-cancel'),hideCancel=!viewer.busy;
 if(cancelDownload.classList.contains('hidden')!==hideCancel){const update=()=>cancelDownload.classList.toggle('hidden',hideCancel);if(director.waiting)directorScroll.layout(update);else update()}
 const storageStatus=$('clip-storage-status');if(storageStatus)storageStatus.textContent=storageMessage;const storageBox=$<HTMLInputElement>('clip-storage-opt-in');if(storageBox)storageBox.disabled=storageDeleting;const deleteCopies=$<HTMLButtonElement>('clip-storage-delete');if(deleteCopies)deleteCopies.disabled=storageDeleting||!joinedRoom||roomProfile!==CHAT_ROOM_PROFILE;const retryCopies=$<HTMLButtonElement>('clip-storage-retry');if(retryCopies){retryCopies.hidden=!storageRetry;retryCopies.disabled=storageDeleting||clips.busy||!joinedRoom||roomProfile!==CHAT_ROOM_PROFILE}
 if($('diagnostics'))display();
 // Complete control layout before the timeline and player follow their targets.
 renderTimeline();viewer.observe();audioPlayer.observe();adaptStreamMedia();
}

$('clip-storage-opt-in').onchange=()=>{const box=$<HTMLInputElement>('clip-storage-opt-in');if(!role||!joinedRoom||roomProfile!==CHAT_ROOM_PROFILE){box.checked=false;return}if(box.checked&&viewingRoomUntil>Date.now()){beginDurableViewing(viewingRoomUntil);startDurableOpening()}storageController.choose(box.checked);if(box.checked)archiveStart?.()};
$('clip-storage-delete').onclick=()=>storageController.delete();
$('clip-storage-retry').onclick=()=>{savedFeedOrder.retry();storageController.retry();if(archiveMissing&&archiveWaitReason==='missing'){archiveRetryRepair?.();return}if(archiveMissing||archiveStatus?.readiness!=='ready'){const old=archiveController;archiveController=undefined;archiveScope=undefined;archiveStore=undefined;if(old)void old.close().finally(()=>archiveStart?.());else archiveStart?.()}}
$('clip-download-cancel').onclick=()=>{if(!viewer.cancelGet())stopWatching();clipNotice('Download cancelled.');renderClips()};

// A new capture starts at the nominal live target after the old publisher has closed.
function startRoomMoments(sourceNote=$<HTMLInputElement>('moments-source-note').value,kind:CaptureKind=captureChoice){if(!momentsSourceNote.check())return;if(hostRestore||hostLeavePending||!matchCurrent()||moments.active||(clips.busy&&!homepageCapture))return;if(!sourcePossible(kind)){clipNotice(captureWords(kind).unavailable);return}captureChoice=kind;$('moments-audio-status').textContent=captureWords(kind).asking;storyOwner={roomId,sourceKey,privateKey:sourcePrivate!,token,invitation:lastInvitation,expiresAt:chatRoomExpiresAt,deadlineMono:chatRoomDeadlineMono};clipStillController.enable($<HTMLInputElement>('clip-still-opt-in').checked);audioController.enable($<HTMLInputElement>('clip-audio-opt-in').checked);$<HTMLInputElement>('moments-source-note').value=sourceNote;if(moments.canStart())clipPictureRate.reset();moments.start(sourceNote);$<HTMLInputElement>('moments-source-note').disabled=moments.active;if(moments.active){storyConnection.start(chatRoomExpiresAt,chatRoomDeadlineMono);if($<HTMLInputElement>('stream-video-auto').checked&&!viewer.userPaused)startStreamWatching();}else{hostSoundIntent.cancel();storyOwner=undefined}};
// Changing what is shared without leaving the room (ADR-135). The capture path fixes its tracks when sharing starts,
// so a change is an orderly stop and start in one press. A tab or a file is chosen first, inside the press, so a
// cancelled picker leaves the current share running. A phone cannot open two cameras at once, so one camera is let go
// before the next is opened.
let sourceSwitch: AbortController | undefined;
let hostDesk: ReturnType<typeof createHostDeskView> | undefined;
function cancelSourceSwitch(){
 const pending=sourceSwitch;
 sourceSwitch=undefined;
 pending?.abort();
}
async function switchSource(kind: CaptureKind){
 if(role!=='host'||roomProfile!==CHAT_ROOM_PROFILE||sourceSwitch||!moments.active||moments.stats().picker)return;
 if(!sourcePossible(kind)){roomShell.captureNotice(captureWords(kind).unavailable);return;}
 const operation=new AbortController();
 const generation=session,previous=captureChoice,note=$<HTMLInputElement>('moments-source-note').value;
 const current=()=>!operation.signal.aborted&&generation===session&&role==='host'&&matchCurrent();
 function requireCurrent(){
  if(!current())throw new DOMException('Sharing cancelled','AbortError');
 }
 async function stopCurrent(){
  requireCurrent();
  captureEndedKind=undefined;
  moments.stop('Changing what is shared.');
  const deadline=performance.now()+15000;
  while(!moments.canStart()||clips.busy){
   requireCurrent();
   if(performance.now()>deadline)throw Error('The previous share is still closing. Try again in a moment.');
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  requireCurrent();
 }
 sourceSwitch=operation;
 clipNotice('');
 renderClips();
 let stream:MediaStream|undefined;
 const cancelFile=()=>fileShare.release();
 try{
  if(kind==='file'){
   operation.signal.addEventListener('abort',cancelFile,{once:true});
   stream=await fileShare.choose(stopCurrent);
   captureRequestStarts.set(stream,performance.now());
  }else if(kind==='camera'&&previous==='camera'){
   await stopCurrent();
   stream=await chooseTimedMomentsCapture('camera');
  }else{
   stream=await chooseTimedMomentsCapture(kind);
   await stopCurrent();
  }
  requireCurrent();
  if(!stream.getVideoTracks().some(track=>track.readyState==='live'))throw Error(captureWords(kind).ended);
  homepageCapture=stream;
  try{
   startRoomMoments(note,kind);
   if(homepageCapture)throw Error('Sharing could not restart. Choose what to share again.');
  }finally{homepageCapture=undefined;}
  stream=undefined;
 }catch(error){
  for(const track of stream?.getTracks()??[])track.stop();
  if(current()){
   if(previous==='file'&&fileShare.state==='idle'&&moments.active)moments.stop('File sharing ended.');
   if(!moments.active)hostSharing.set(roomId,'stopped');
   const cancelled=error instanceof Error&&(error.name==='AbortError'||error.name==='NotAllowedError'||error.message==='No file was chosen.');
   const reason=cancelled?'':error instanceof Error?error.message:'The selected source could not be shared.';
   const message=[reason,moments.active?'Still sharing as before.':'Choose a source to start sharing.'].filter(Boolean).join(' ');
   clipNotice(message);
   roomShell.captureNotice(message);
  }
 }finally{
  operation.signal.removeEventListener('abort',cancelFile);
  if(sourceSwitch===operation)sourceSwitch=undefined;
  if(generation===session)renderClips();
 }
}
function flipCamera(){
 const menu=document.getElementById('camera-choice') as HTMLSelectElement|null;
 const next=nextActiveCamera();
 if(!menu||sourceSwitch||next===undefined||captureChoice!=='camera')return;
 menu.value=next;
 void switchSource('camera');
}
// Guests' sources (ADR-137), on the host's device. A guest's source is one more thing the desk can put on air.
const guestName=(peer:string)=>voiceName(peer)||'A guest';
function deskGuests():DeskGuest[]{return role==='host'&&roomProfile===CHAT_ROOM_PROFILE?desk.requests().map(request=>({...request,name:voiceName(request.peer)})):[]}
function guestCapture(){
 const peer=guestPick,request=peer?desk.requests().find(entry=>entry.peer===peer):undefined,stream=peer?desk.streamOf(peer):undefined;
 if(!peer||!request||!stream||!stream.getVideoTracks().some(track=>track.readyState==='live'))throw Error(captureWords('guest').unavailable);
 // Clone before announcing the change. The desk redraws synchronously when air() marks the guest.
 const tracks:MediaStreamTrack[]=[];
 try{
  for(const track of stream.getTracks())tracks.push(track.clone());
  guestCaptureStream=new MediaStream(tracks);
  guestPending={peer,kind:request.kind};
  if(!desk.air(peer)||!guestCaptureStream)throw Error(captureWords('guest').unavailable);
  return guestCaptureStream;
 }catch(error){
  for(const track of tracks)track.stop();
  guestPending=undefined;
  guestCaptureStream=undefined;
  throw error;
 }
}
function putGuestOnAir(peer:string){
 if(role!=='host'||sourceSwitch||!matchCurrent()||!desk.streamOf(peer))return;
 guestPick=peer;
 if(moments.active)void switchSource('guest');else startRoomMoments(undefined,'guest');
 renderClips();
}
function guestLost(peer:string){
 const pending=guestPending?.peer===peer;
 const sharing=moments.active&&captureChoice==='guest'&&guestOnAir?.peer===peer;
 if(!pending&&!sharing)return;
 if(pending){
  guestPending=undefined;
  for(const track of guestCaptureStream?.getTracks()??[])track.stop();
  guestCaptureStream=undefined;
  cancelSourceSwitch();
 }
 if(guestOnAir?.peer===peer)guestOnAir=undefined;
 if(!sharing&&!(pending&&moments.active&&captureChoice==='guest'&&!guestOnAir))return;
 cancelSourceSwitch();hostSharing.set(roomId,'stopped');moments.stop('The guest’s source ended.');
 roomShell.captureNotice(`${guestName(peer)} is off air: their source stopped.`);
}
// What the desk says is on air follows what is being shared, so a change that fails part-way cannot leave a guest
// believing they are on air.
function syncGuestAir(){
 if(role!=='host'||sourceSwitch||deskSyncing)return;
 // A synchronous desk redraw can happen while the capture picker is handing off the guest stream.
 if(guestPending&&moments.active&&captureChoice==='guest'&&moments.stats().picker)return;
 const on=moments.active&&captureChoice==='guest'?(guestOnAir??guestPending)?.peer:undefined,marked=desk.requests().find(request=>request.onAir)?.peer;
 if(!on){guestOnAir=undefined;guestPending=undefined;guestCaptureStream=undefined}
 if(marked===on)return;
 deskSyncing=true;
 try{if(!desk.air(on)&&on)guestLost(on)}finally{deskSyncing=false}
}
function deskChanged(){
 if(deskSyncing)return;
 renderGuestOffer();
 if(role&&roomProfile===CHAT_ROOM_PROFILE)renderClips();
}
function renderDeskNext(guests:DeskGuest[]){
 const box=document.getElementById('desk-next'),video=document.getElementById('desk-next-video') as HTMLVideoElement|null;
 if(!box?.classList||!video)return;
 const guest=guests.find(entry=>entry.peer===deskOpen);
 const show=(stream?:MediaStream,sound=false)=>{
  if((video.srcObject??null)===(stream??null)){if(stream&&video.muted!==!sound)video.muted=!sound;return}
  video.srcObject=stream??null;
  if(!stream)return;
  video.muted=!sound;
  void video.play?.().catch(()=>{video.muted=true;void video.play?.().catch(()=>{})});
 };
 if(!guest){deskOpen=undefined;box.classList.toggle('hidden',true);show();return}
 const who=guestName(guest.peer),what=deskKindWords(guest.kind),asking=guest.state==='asking';
 box.classList.toggle('hidden',false);
 const write=(id:string,value:string)=>{const el=document.getElementById(id);if(el&&el.textContent!==value)el.textContent=value};
 write('desk-next-title',asking?`${who} wants to share a ${what}`:guest.onAir?`On air: ${who}’s ${what}`:`Next: ${who}’s ${what}`);
 write('desk-next-note',asking?'No picture until you accept. They have agreed that what goes on air can be transcribed and can appear in the room’s posts.'
  :guest.onAir?'The room sees and hears this about 20 seconds after you.'
  :guest.connected?'Live to you only. Nobody else sees it yet.':'Connecting to their device…');
 const picture=video.parentElement;if(picture)picture.hidden=asking;
 // A guest's camera is heard here as it happens, so the host can talk with them: unless they are already heard in
 // Talk, where hearing them here too would be an echo. On air they are muted in Talk, so this is how the host hears
 // them. A tab or a file is heard on air.
 const heardInTalk=voice.state().people.some(person=>person.id===guest.peer&&!person.muted);
 show(asking?undefined:desk.streamOf(guest.peer),guest.kind==='camera'&&!heardInTalk);
 const button=(id:string,visible:boolean,enabled=true)=>{const el=document.getElementById(id) as HTMLButtonElement|null;if(el){el.hidden=!visible;el.disabled=!enabled}};
 button('desk-accept',asking);button('desk-decline',asking);
 button('desk-air',!asking&&!guest.onAir,guest.connected&&!sourceSwitch&&matchCurrent());
 button('desk-off-air',guest.onAir,!sourceSwitch);
 button('desk-remove',!asking&&!guest.onAir,!sourceSwitch);
}
{
 const bind=(id:string,action:(peer:string)=>void)=>{const el=document.getElementById(id);if(el)el.onclick=()=>{if(role==='host'&&deskOpen)action(deskOpen)}};
 bind('desk-accept',peer=>{desk.accept(peer);desk.cue(peer)});
 bind('desk-decline',peer=>desk.decline(peer));
 bind('desk-remove',peer=>desk.decline(peer));
 bind('desk-air',peer=>putGuestOnAir(peer));
 bind('desk-off-air',()=>stopSharing());
 bind('desk-next-close',()=>{deskOpen=undefined;desk.cue(undefined)});
}

// Guests' sources (ADR-137), on the guest's device.
const guestSources=()=>possibleSources().filter((kind):kind is DeskSourceKind=>kind!=='guest');
function guestCameraOnAir(){const offer=desk.guest();return offer.phase==='air'&&offer.kind==='camera'}
function openGuestSource(kind:DeskSourceKind){
 return kind==='camera'?chooseCamera(navigator.mediaDevices,handheld()?{facing:guestFacing}:{},15)
  :kind==='file'?fileShare.choose():navigator.mediaDevices.getDisplayMedia(displayCaptureOptions(15));
}
function guestAir(on:boolean,kind:DeskSourceKind){
 if(kind!=='camera')return;
 // On air, a camera's sound reaches the room with its picture. Heard in Talk as well it would be heard twice, and
 // the room's own sound must not play into the microphone that is sending it.
 if(on){
  edgePlayer?.mute();
  const call=voice.state();
  if(call.phase==='asking')voice.leave();
  else if(call.phase==='on'&&(!call.muted||call.startingMicrophone)){deskMutedTalk=true;void voice.setMuted(true)}
 }else if(deskMutedTalk){deskMutedTalk=false;if(voice.state().phase==='on')void voice.setMuted(false)}
 voiceView.render(voice.state());
}
function renderGuestOffer(){
 const box=document.getElementById('guest-offer');
 if(!box?.classList||!box.dataset)return;
 const sources=role==='viewer'&&roomProfile===CHAT_ROOM_PROFILE&&deskPossible?guestSources():[];
 box.classList.toggle('hidden',!sources.length);
 if(!sources.length)return;
 const offer=desk.guest(),idle=offer.phase==='idle'||offer.phase==='opening';
 box.dataset.desk=offer.phase==='air'?'air':idle?'idle':'desk';
 const get=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T|null;
 const write=(id:string,value:string)=>{const el=get(id);if(el&&el.textContent!==value)el.textContent=value};
 const open=get<HTMLButtonElement>('guest-open'),form=get('guest-offer-form'),menu=get<HTMLSelectElement>('guest-source-choice'),ask=get<HTMLButtonElement>('guest-ask');
 if(open){open.hidden=!idle;open.setAttribute('aria-expanded',String(idle&&guestFormOpen))}
 if(form)form.hidden=!idle||!guestFormOpen;
 if(menu&&typeof menu.replaceChildren==='function'){
  const shown=sources.join(',');
  if(menu.dataset.sources!==shown){
   const chosen=menu.value;
   menu.replaceChildren(...sources.map(kind=>{const entry=document.createElement('option');entry.value=kind;entry.textContent=sourceName(kind);return entry}));
   if(sources.some(kind=>kind===chosen))menu.value=chosen;
   menu.dataset.sources=shown;
  }
  menu.hidden=sources.length<2;menu.disabled=offer.phase==='opening';
 }
 if(ask){ask.disabled=offer.phase==='opening';const words=offer.phase==='opening'?'Starting…':'Ask the host';if(ask.textContent!==words)ask.textContent=words}
 const card=get('guest-offer-card');if(card)card.hidden=idle;
 const what=offer.kind?deskKindWords(offer.kind):'source';
 write('guest-offer-title',offer.phase==='air'?'You are on air':offer.phase==='asking'?'Waiting for the host':offer.sending?`The host is looking at your ${what}`:`Your ${what} is on the desk`);
 write('guest-offer-detail',offer.phase==='air'?(offer.kind==='camera'
   ?'The room sees and hears this device, about 20 seconds from now. You are muted in Talk for the room while you are on air.'
   :`The room sees and hears your ${what}, about 20 seconds from now.`)
  :offer.phase==='asking'?'Nobody can see it yet. Your request stays open until you undo it.'
  :offer.sending?'Only the host can see it. The room cannot.':'The host can put it on air when they choose. This turns red the moment they do.');
 const self=get<HTMLVideoElement>('guest-self'),stream=idle?undefined:desk.offering();
 if(self&&(self.srcObject??null)!==(stream??null)){self.srcObject=stream??null;if(stream){self.muted=true;void self.play?.().catch(()=>{})}}
 const flip=get<HTMLButtonElement>('guest-flip');if(flip)flip.hidden=idle||offer.kind!=='camera'||!handheld();
 const problem=get('guest-offer-problem');if(problem){problem.hidden=!offer.problem;if(problem.textContent!==offer.problem)problem.textContent=offer.problem}
}
{
 const on=(id:string,action:()=>void)=>{const el=document.getElementById(id);if(el)el.onclick=()=>{if(role==='viewer')action()}};
 on('guest-open',()=>{guestFormOpen=!guestFormOpen;renderGuestOffer()});
 on('guest-ask',()=>{
  const menu=document.getElementById('guest-source-choice') as HTMLSelectElement|null,sources=guestSources();
  const kind=sources.find(entry=>entry===menu?.value)??sources[0];
  if(!kind)return;
  guestFormOpen=false;
  void desk.ask(kind,()=>openGuestSource(kind));
 });
 on('guest-undo',()=>desk.undo());
 on('guest-flip',()=>{guestFacing=guestFacing==='environment'?'user':'environment';void desk.swap(()=>chooseCamera(navigator.mediaDevices,{facing:guestFacing},15))});
}
// The host's desk (ADR-136): a tile is the source menu and its button in one press.
function pressDeskTile(tile:DeskTile){
 if(tile.kind==='guest'){
  if(role!=='host'||!tile.peer)return;
  // Opening a guest's tile asks for their picture, for the host alone. Only one guest is looked at at a time.
  deskOpen=tile.peer;desk.cue(tile.peer);renderClips();return;
 }
 if(sourceSwitch||!moments.active||role!=='host')return;
 const sources=document.getElementById('source-choice') as HTMLSelectElement|null,cameras=document.getElementById('camera-choice') as HTMLSelectElement|null;
 if(tile.kind==='camera'){
  if(!cameras||tile.camera===undefined||!cameraValues().includes(tile.camera))return;
  cameras.value=tile.camera;
 }
 if(sources)sources.value=tile.kind;
 void switchSource(tile.kind);
}
hostDesk=(()=>{const box=document.getElementById('host-desk');return box?.ownerDocument&&typeof box.prepend==='function'?createHostDeskView(box,pressDeskTile):undefined})();
$('moments-start').onclick=()=>{
 if(sourceSwitch)return;
 const kind=chosenSource('source-choice');
 if(moments.active)void switchSource(kind);
 else startRoomMoments(undefined,kind);
};
{const flip=document.getElementById('camera-flip');if(flip)flip.onclick=flipCamera;}
{const change=document.getElementById('capture-change');if(change)change.onclick=()=>roomShell.toggleChange();}
{const menu=document.getElementById('source-choice');if(menu)menu.onchange=()=>renderClips();}
{const menu=document.getElementById('entry-source');if(menu)menu.onchange=showEntrySource;}
$('capture-reselect').onclick=()=>{if(!captureEndedKind)return;if(captureChoice==='guest')startRoomMoments(undefined,chosenSource('source-choice'));else startRoomMoments();renderClips()};
function stopSharing(){cancelSourceSwitch();captureEndedKind=undefined;if(moments.active)hostSharing.set(roomId,'stopped');moments.stop(captureWords(captureChoice).stopped);}
$('moments-stop-global').onclick=stopSharing;
$('clip-still-opt-in').onchange=()=>{
 const enabled=$<HTMLInputElement>('clip-still-opt-in').checked;
 clipStillController.enable(enabled);
 if(enabled&&transcriptSource)programmeStillCapture.start(screenReadingTrack,transcriptSource);
 else programmeStillCapture.stop();
};
$('clip-pictures-auto').onchange=()=>{setAutomaticPictures($<HTMLInputElement>('clip-pictures-auto').checked);keptPage?.automaticAssetChanged();};
$('watch-start').onclick=event=>{try{requireSocialPlaybackAuthority()}catch{return}clearRetainedClipCue();const state=programme.state,wasExplicitPause=explicitProgrammePause;explicitProgrammePause=false;if(state.intent==='paused'&&wasExplicitPause){if(event?.isTrusted){automaticFollowing.update(false);automaticFollowing.rearm()}if(state.selection?.finished&&!audioPlayer.ownsPlayback&&!viewer.selection){viewer.releaseManualHold();programme.backToLive();startStreamWatching()}else programme.resume();refreshAutomaticAnchoring();return}if(!audioPlayer.ownsPlayback&&!viewer.selection&&state.selection?.finished){viewer.releaseManualHold();programme.backToLive()}else if(state.intent==='paused'||state.blocked)programme.resume();if(audioPlayer.ownsPlayback){director.rearm();audioPlayer.resume()}else startStreamWatching()};
$('audio-resume').onclick=()=>{director.rearm();audioStage.follow();audioPlayer.resume();audioStage.reveal()};
$('audio-stop').onclick=()=>{keptPage?.pause();explicitProgrammePause=true;programme.pause();if(programmeAudioToken)programme.skipClip(programmeAudioToken);audioPlayer.stop('Audio stopped.')};
$('stream-audio-jump').onclick=()=>{feedGrid.revealElement(clipAudio);director.rearm();audioStage.reveal()};
$('clip-audio-opt-in').onchange=()=>audioController.enable($<HTMLInputElement>('clip-audio-opt-in').checked);
function resetScoreSelection() {
 ++scoreCueRevision;
 scoreDelivery.reset();
 screenReading.resetScoreCue();
 hostProgrammeEvents?.detector.resetScoreboard();
 hostProgrammeEvents?.scoreCandidates.clear();
 programmeEventTick();
}
$('screen-reading-opt-in').onchange=()=>{resetProgrammeStillContext();resetScoreSelection();syncScreenReading()};
$('screen-reading-use').onclick=()=>{const reading=currentScreenGraphic(screenReading.state(),Date.now()),input=$<HTMLInputElement>('chat-text');if(!reading||role!=='host')return;const draft=appendScreenReadingDraft(input.value,reading,input.maxLength);if(draft===undefined){$('screen-reading-status').textContent='There is not enough room in your message for the complete reading. Your message is unchanged.';input.focus();return}input.value=draft;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus()};
const joinVideoAuto=$<HTMLInputElement>('join-video-auto');
const streamVideoAuto=$<HTMLInputElement>('stream-video-auto');
const streamVideoKeyOnly=$<HTMLInputElement>('stream-video-key-only');
joinVideoAuto.checked=streamVideoAuto.checked=readVideoPreparationPreference('automatic',true);
streamVideoKeyOnly.checked=readVideoPreparationPreference('keyMomentsOnly',false);
const unsavedVideoChoices=new Set<VideoPreparationPreference>();
function rememberVideoPreparation(choice:VideoPreparationPreference,value:boolean){
 if(saveVideoPreparationPreference(choice,value))unsavedVideoChoices.delete(choice);
 else unsavedVideoChoices.add(choice);
 const status=unsavedVideoChoices.size?'This video choice applies while this page is open. Your browser could not save it.':'';
 for(const id of ['join-video-save-status','stream-video-save-status']){
  const message=$(id);
  if(message.textContent!==status)message.textContent=status;
 }
}
joinVideoAuto.onchange=()=>rememberVideoPreparation('automatic',joinVideoAuto.checked);
streamVideoKeyOnly.onchange=()=>{
 rememberVideoPreparation('keyMomentsOnly',streamVideoKeyOnly.checked);
 keyMomentCache=undefined;viewer.recheckAutomatic();keptPage?.automaticAssetChanged();
};
streamVideoAuto.onchange=()=>{
 joinVideoAuto.checked=streamVideoAuto.checked;
 rememberVideoPreparation('automatic',streamVideoAuto.checked);
 if(streamVideoAuto.checked){viewer.releaseManualHold();startStreamWatching()}else stopWatching();
 keptPage?.automaticAssetChanged();
};
// Native volumechange is queued: an earlier app-set unmute can arrive before
// the live play promise establishes owner. Only the retained provisional grant
// may authorize sound in that interval; prepared clips remain muted.
function provisionalLiveSound(){
 const state=programme.state;
 return !!retainedAudio&&!!role&&programmeSoundEnabled()&&state.intent==='live'&&state.pending==='live'&&programme.canConsumeLive&&!state.soundError;
}
function syncProgrammeOutputMute(){
 const owner=programme.state.owner;
 keptPage?.syncSound();
 const audible=!edgeAudible&&programmeSoundEnabled()&&!savedPlaying&&!retainedSourceChoice?.state().busy;
 const quiet=!audible||sharedTabSound.quietRoom;
 for(const [kind,media] of [['live',liveAudio],['live',alternateLiveAudio],['video',clipVideo],['audio',clipAudio]] as const){
  if(kind==='live'&&media!==activeAudio()){programmeMute(media,true);continue;}
  if(kind!=='live'||!retainedAudio)programmeMute(media,quiet||owner!==kind);
 }
 syncPictureBreakPlayback();
 const audibleLive=audible&&hostMonitorSafe();
 modernAudio?.controller.setMuted(!audibleLive||sharedTabSound.quietRoom||owner!=='live');
 const retainedElement=activeAudio();
 try{
  retainedTabSoundHold.sync(retainedAudio,sharedTabSound.quietRoom,
   audibleLive&&!explicitProgrammePause&&(owner==='live'||provisionalLiveSound()),!retainedElement.paused,()=>activeAudio().muted);
 }finally{
  if(retainedAudio)appMediaVolume.set(retainedElement,{muted:retainedElement.muted,volume:retainedElement.volume});
 }
}
function applyStreamSound(){
 const enable=programmeSoundEnabled();
 if(retainedSourceChoice?.state().busy){syncProgrammeOutputMute();renderStreamControls();return;}
 if(!enable&&retainedAudio&&programme.canConsumeLive)retainedAudio.pause();
 sharedTabSound.refresh();modernAudio?.controller.setProgrammeIntent(deriveProgrammeAudioIntent(programme.state,enable));syncProgrammeOutputMute();
 if(enable&&!sharedTabSound.quietRoom&&retainedAudio&&programme.canConsumeLive&&programme.state.owner==='live')void retainedAudio.play().catch(()=>{});
 if(role==='host')queueMicrotask(syncProgrammeLive);
 renderStreamControls();
}
function setStreamSound(enable:boolean){
 edgePlayer?.mute();
 pictureBreakSoundOverride=undefined;
 streamSoundEnabled=enable;
 durableViewing?.update('muted',!enable);
 applyStreamSound();
 if(enable)syncPictureBreakPlayback(true);
}
function chooseStreamSound(enabled:boolean){setStreamSound(enabled)}
function toggleStreamSound(){chooseStreamSound(!programmeSoundEnabled())}
// A picture break changes what plays during this room visit. Explicit use of
// the normal sound control still updates the viewer's saved choice.
function syncPictureBreakPlayback(retry=false){
 const listener=pictureBreakAudioViewer;
 const state=programme.state;
 const postHasOutput=state.owner==='audio'||state.owner==='video'||state.pending==='audio'||state.pending==='video'||state.visual.playing||state.visual.pending;
 const enabled=!!listener&&role==='viewer'&&pictureBreakListening&&programmeSoundEnabled()&&!savedPlaying&&!edgeAudible&&!sharedTabSound.quietRoom&&!postHasOutput&&!state.soundError;
 // Software controls for a manual post always take precedence over the fallback.
 pictureBreakElement.muted=!enabled;
 if(!enabled){
  if(!pictureBreakElement.paused)listener?.pause({keepLatest:true});
  return;
 }
 if(!pictureBreakElement.paused)return;
 const status=listener.status();
 if(!status.returnReady&&!status.joiningLatest&&(status.positionExpired||status.failureClass==='availability')&&performance.now()>=pictureBreakAudioRetryAt){
  pictureBreakAudioRetryAt=performance.now()+5000;
  listener.rejoin();
  return;
 }
 if(!status.returnReady||status.native?.intent||status.native?.state==='blocked'&&!retry)return;
 if(listener.seekLatest())void listener.play().catch(()=>{});
}
function updatePictureBreakAudio(s:StreamViewerSnapshot){
 const listening=s.available&&(s.breakMode==='sound'||(s.away&&s.breakMode!=='words'));
 const changed=listening!==pictureBreakListening;
 pictureBreakListening=listening;
 if(!listening&&pictureBreakAudioViewer){
  const listener=pictureBreakAudioViewer;
  pictureBreakAudioViewer=undefined;
  pictureBreakElement.muted=true;
  listener.close();
 }
 if(changed&&listening&&role==='viewer'&&liveAudioRoom&&ws){
  const head=liveAudioRoom.currentHead();
  if(head)acceptRoomLegacyHead('viewer',head,liveAudioRoom,session,ws);
 }
 if(changed)syncPictureBreakPlayback();
}
function pictureBreakSound(mode:BreakMode,chosen:boolean){
 const override=mode==='words'?false:mode==='sound'&&chosen?true:undefined;
 if(override===pictureBreakSoundOverride)return;
 pictureBreakSoundOverride=override;
 applyStreamSound();
}
$('stream-sound').onclick=toggleStreamSound;
for(const id of ['video-sound','audio-sound'])$(id).onclick=toggleStreamSound;
clipVideo.addEventListener('seeked',()=>{if(!$('clip-reconnect-cue').hidden)showRetainedClipCue()});
let lastRevealedPost:number|undefined;
clipVideo.addEventListener('playing',()=>{
 if(!clipVideo.paused&&clipVideo.currentSrc===clipVideo.getAttribute('src'))clearRetainedClipCue();
 const state=programme.state,selection=state.selection;
 if(selection?.kind!=='video'||selection.finished||!state.visual.playing&&!state.visual.pending||
    clipVideo.paused||clipVideo.ended||clipVideo.readyState<3||!clipVideo.src||clipVideo.currentSrc!==clipVideo.src)return;
 videoPlayingEvidence={token:selection.token,src:clipVideo.src};
 renderProgramme();
 // On a small screen the new controls can open underneath Chat. Correct
 // that overlap only on the first deliberate play of an on-screen post.
 if(selection.origin!=='manual'||lastRevealedPost===selection.token)return;
 lastRevealedPost=selection.token;
 if(document.hidden||document.fullscreenElement||$('room-live-player').hidden||
    document.activeElement?.matches?.('input,textarea,[contenteditable=true]'))return;
 const chat=$('chat-open').getBoundingClientRect(),video=clipVideo.getBoundingClientRect();
 const seek=$('video-seek').getBoundingClientRect();
 if(chat.width&&seek.width&&video.top<chat.top&&video.bottom>0&&
    chat.right>seek.left&&chat.left<seek.right&&seek.bottom>chat.top&&video.height+160<chat.top){
  directorScroll.move(clipVideo,'center');
 }
});
for(const event of ['waiting','pause','ended','emptied','error'] as const)clipVideo.addEventListener(event,()=>{
 const evidence=videoPlayingEvidence,selection=programme.state.selection;
 if(!evidence||selection?.kind!=='video'||selection.token!==evidence.token||clipVideo.src!==evidence.src)return;
 const sourceMatches=clipVideo.currentSrc===evidence.src;
 const relevant=event==='pause'?sourceMatches&&clipVideo.paused:event==='ended'?sourceMatches&&clipVideo.ended:event==='waiting'?sourceMatches&&clipVideo.readyState<3:event==='emptied'?clipVideo.readyState===0&&!clipVideo.currentSrc:sourceMatches&&!!clipVideo.error;
 if(relevant){videoPlayingEvidence=undefined;renderProgramme()}
});
for(const media of [clipVideo,clipAudio,liveAudio,alternateLiveAudio])media.addEventListener('volumechange',()=>{
 if(synchronisingSound)return;
 const appVolume=appMediaVolume.get(media);
 if(appVolume?.muted===media.muted&&appVolume.volume===media.volume)return;
 appMediaVolume.delete(media);
 const kind=media===clipVideo?'video':media===clipAudio?'audio':'live';
 if(sharedTabSound.quietRoom||(kind==='live'&&media!==activeAudio())){if(!media.muted)programmeMute(media,true);return;}
 if(programme.state.owner===kind)chooseStreamSound(!media.muted&&media.volume>0);
 else if(kind==='live'&&provisionalLiveSound()){if(media.muted||media.volume<=0)chooseStreamSound(false)}
 else if(!media.muted)programmeMute(media,true,kind==='live');
});
for(const media of [clipVideo,clipAudio])for(const event of ['playing','timeupdate','seeking'] as const)media.addEventListener(event,()=>{try{requireSocialPlaybackAuthority()}catch{programmeMute(media,true);try{media.pause()}catch{}}});
for(const [kind,media] of [['live',liveAudio],['live',alternateLiveAudio],['video',clipVideo],['audio',clipAudio]] as const){media.addEventListener('pause',()=>{if(kind==='live'&&media!==activeAudio())return;if(kind==='live'&&media.paused&&!media.ended&&programme.state.owner===kind){if(retainedAudio?.status().playback.phase==='paused')return;if(audioPlayer.selection&&!audioPlayer.ownsPlayback)audioPlayer.stop();explicitProgrammePause=true;programme.pause()}});media.addEventListener('play',()=>{if(kind!=='live'){try{requireSocialPlaybackAuthority()}catch{programmeMute(media,true);try{media.pause()}catch{}return}}if(kind==='live'&&media!==activeAudio()){programmeMute(media,true,true);media.pause();return;}if(kind==='video'?(programme.state.visual.pending||programme.state.visual.playing):(programme.state.pending===kind||programme.state.owner===kind))return;programmeMute(media,true,kind==='live');try{media.pause()}catch{}})}
function backToProgrammeLive(){keptPage?.pause();viewer.cancelPendingBookmarkPlay();const status=activeViewer()?.status();if(role==='viewer'&&(retainedAudio?retainedTerminalConsumed(retainedAudio.status()):status?.sourceState==='ended'&&status?.native?.state==='ended')&&!programme.state.selection&&!viewer.selection&&!audioPlayer.ownsPlayback)return;explicitProgrammePause=false;const selected=viewer.selection;if(selected)viewer.request(selected.clipId,'skip');if(audioPlayer.ownsPlayback)audioPlayer.stop();viewer.releaseManualHold();if(status?.positionExpired||status?.state==='error'||!!status?.failureClass&&!status.native){activeViewer()?.rejoin();syncProgrammeLive()}programme.backToLive()}
$('programme-source-switch').onclick=()=>{if(archiveMissing&&!retainedAudio){archiveMissing=false;archiveRepairToken=undefined;archiveRepairCursor=undefined;archiveRepairState='idle';const pending=[...archiveHeads.entries()];archiveHeads.clear();const room=liveAudioRoom,socket=ws,generation=session;if(room&&socket)for(const [profile,head] of pending)acceptRetainedHead(head,profile,room,generation,socket);archiveRender();renderProgramme();return}void retainedSourceChoice?.confirm().then(()=>renderProgramme())};
$('programme-back-live').onclick=backToProgrammeLive;
$('room-live-post-return').onclick=()=>{
 backToProgrammeLive();
 const panel=$('room-live-player');
 if(!panel.hidden){
  panel.scrollIntoView({block:'start',behavior:'instant'});
  $('room-live-status').focus({preventScroll:true});
 }
};
$('stream-sound-choice-jump').onclick=()=>{
 const panel=$('programme-source-choice'),button=$<HTMLButtonElement>('programme-source-switch');
 if(panel.classList.contains('hidden')||button.disabled)return;
 panel.scrollIntoView({block:'center',behavior:'instant'});
 // Keep the skip warning and its action together above floating stream controls.
 correctReadableScroll($('session-panel'),$('programme-source-choice-action'));
 button.focus({preventScroll:true});
};
for(const id of ['video-back-live','audio-back-live'])$(id).onclick=backToProgrammeLive;
$('stream-playing-jump').onclick=()=>{feedGrid.revealElement(clipVideo);director.rearm();clipStage.reveal()};
$('watch-stop').onclick=()=>{keptPage?.pause();viewer.cancelPendingBookmarkPlay();automaticFollowing.veto();explicitProgrammePause=true;director.veto();if(audioPlayer.selection&&!audioPlayer.ownsPlayback)audioPlayer.stop();programme.pause();if(audioPlayer.hasReleasedAutomatic)audioPlayer.stop();if(!$('clip-reconnect-cue').hidden)showRetainedClipCue();updateVideoFocus()};
const videoPauseCurrent=$<HTMLButtonElement>('watch-pause-current');if(videoPauseCurrent)videoPauseCurrent.onclick=()=>{viewer.cancelPendingBookmarkPlay();director.veto();videoPlayingEvidence=undefined;if(audioPlayer.selection&&!audioPlayer.ownsPlayback)audioPlayer.stop();programme.pauseVisual();streamStatus('Clip paused. Press Play this clip to continue.')};
const audioPauseCurrent=$<HTMLButtonElement>('audio-pause-current');if(audioPauseCurrent)audioPauseCurrent.onclick=()=>{viewer.cancelPendingBookmarkPlay();explicitProgrammePause=true;director.veto();programme.pause();if(audioPlayer.hasReleasedAutomatic)audioPlayer.stop();else audioPlayer.pause()};
$('watch-resume').onclick=()=>{clearRetainedClipCue();director.rearm();audioPlayer.stop();clipStage.follow();viewer.resume();clipStage.reveal()};
$('clip-caption-opt-in').onchange=()=>{clipCaptionController.enable($<HTMLInputElement>('clip-caption-opt-in').checked);speechReadiness.update(transcriptSource)};
$('commentary-opt-in').onchange=()=>{editorClipSource?.clear();transcriptEventSelection.cancel();commentaryController.enable($<HTMLInputElement>('commentary-opt-in').checked);reportDesk.enable($<HTMLInputElement>('commentary-opt-in').checked);};
$('transcript-opt-in').onchange=()=>{stopTranscript();prepareSourceSpeech(transcriptSource);if(!transcriptEnabled())transcriptStatus('Automatic live transcription is off.');else if(!transcriptSource)transcriptStatus('Share a tab with sound to start automatic transcription.');};
for(const id of ['entry-hosted-transcription','hosted-transcription']){
 const box=document.getElementById(id) as HTMLInputElement|null;
 box?.addEventListener?.('change',()=>{
  if(!hostedTranscriptionEndpoint()||(id==='hosted-transcription'&&role!=='host'))return;
  hostedSpeechPreferred=box.checked;
  rememberHostPreference('hosted-transcription',box.checked);
  showHostedTranscriptionChoice();
  if(role==='host'){stopTranscript();prepareSourceSpeech(transcriptSource)}
 });
}
const hostScoreChoice=document.getElementById('screen-reading-opt-in') as HTMLInputElement|null;
if(hostScoreChoice){
 hostScoreChoice.checked=hostPreference('screen-reading');
 hostScoreChoice.addEventListener?.('change',()=>rememberHostPreference('screen-reading',hostScoreChoice.checked));
}
// Entry choices mirror the existing controls; their defaults remain authoritative.
for(const [entryId,actualId] of [['entry-transcript','transcript-opt-in'],['entry-commentary','commentary-opt-in'],['entry-captions','clip-caption-opt-in'],['entry-score','screen-reading-opt-in'],['entry-export','clip-export-opt-in'],['entry-cloud','cloud-ladder-enabled']]){
 const entry=document.getElementById(entryId) as HTMLInputElement|null,actual=document.getElementById(actualId) as HTMLInputElement|null;
 if(!entry||!actual)continue;entry.checked=actual.checked;
 entry.addEventListener?.('change',()=>{actual.checked=entry.checked;actual.dispatchEvent?.(new Event('change',{bubbles:true}))});
 actual.addEventListener?.('change',()=>{entry.checked=actual.checked});
}
const entryListing = document.getElementById('entry-public') as HTMLInputElement|null;
const pageListing = document.getElementById('page-list-public') as HTMLInputElement|null;
/** The undertaking is given for one room. The next room starts private until it is ticked again. */
function resetUndertakings(){for(const section of ['entry','page']){const box=document.getElementById(`${section}-undertaking`) as HTMLInputElement|null;if(box)box.checked=false}}
const undertakingGiven=(section:'entry'|'page')=>(document.getElementById(`${section}-undertaking`) as HTMLInputElement|null)?.checked===true;
function showListingChoices() {
 // A new room is private until its owner ticks the undertaking: no listing, and no sharing outside the room (ADR-127).
 const undertakings=config?.roomUndertakings===1;
 for(const section of ['entry','page'] as const){
  const box=document.getElementById(`${section}-undertakings`),listing=section==='entry'?entryListing:pageListing;
  if(box)box.hidden=!undertakings;
  if(listing){listing.disabled=undertakings&&!undertakingGiven(section);if(listing.disabled)listing.checked=false}
 }
 if(!role){setExportConsent(!undertakings||undertakingGiven('entry'));document.body?.classList?.toggle?.('room-private',!roomSharingAllowed())}
 const badge=document.getElementById('access-badge');
 if(badge){
  badge.hidden=!undertakings;
  badge.textContent=entryListing?.checked?'Listed':undertakingGiven('entry')?'Unlisted':'Private';
 }
 const entryCover = document.getElementById('entry-cover-setting');
 const entryJoin = document.getElementById('entry-join');
 const pageJoin = document.getElementById('page-join');
 const pageCover = document.getElementById('page-cover-setting');
 if (entryCover) entryCover.hidden = config?.directoryCover!==1 || !entryListing?.checked;
 if (entryJoin) entryJoin.hidden = !entryListing?.checked;
 if (pageCover) pageCover.hidden = config?.directoryCover!==1 || !pageListing?.checked;
 if (pageJoin) pageJoin.hidden = !pageListing?.checked;
}
entryListing?.addEventListener('change',showListingChoices);
for(const section of ['entry','page'])document.getElementById(`${section}-undertaking`)?.addEventListener?.('change',showListingChoices);
pageListing?.addEventListener('change',showListingChoices);

type NewListing = {listed:boolean; askFirst:boolean; cover:boolean; undertaking:boolean};
function newListing(section:'entry'|'page'): NewListing {
 const undertaking = undertakingGiven(section);
 const listed = (config?.roomUndertakings!==1 || undertaking) && (section==='entry' ? entryListing : pageListing)?.checked === true;
 const coverSetting = document.getElementById(`${section}-cover-setting`);
 const cover = document.getElementById(`${section}-cover`) as HTMLInputElement|null;
 return {listed, askFirst:listed && document.querySelector<HTMLInputElement>(`input[name="${section}-join"]:checked`)?.value==='ask',
  cover:listed && config?.directoryCover===1 && coverSetting?.hidden===false && cover?.checked===true, undertaking};
}
const entryDeviceHint=document.getElementById('entry-device-hint');if(entryDeviceHint){entryDeviceHint.hidden=displayPossible();if(cameraPossible()||filePossible())entryDeviceHint.textContent='To share a tab, use desktop Chrome or Edge.';}
showSourceChoices();void showCameraChoices();navigator.mediaDevices?.addEventListener?.('devicechange',()=>{void showCameraChoices()});

$('transcript-prepare').onclick=()=>{if(role!=='host'||speechReadiness.busy)return;if(!transcriptSource?.track){transcriptStatus('Share a tab with sound to prepare transcription automatically.');return}prepareSourceSpeech(transcriptSource)};

function renderFeed(){
 renderTimeline();
 const voiceAvailabilityChanged=voiceView.available(voicePossible&&!!role&&roomProfile===CHAT_ROOM_PROFILE);
 const call=voice.state();
 // Feed updates can supply new participant names while a call is open.
 if(voiceAvailabilityChanged||call.phase==='on')voiceView.render(call);
 showFeedKeptNote();
 appTabs.refreshPeople();
 const ready=[...chatReady].filter(id=>peers.has(id));
 const preparing=config.memberHistory===1&&roomProfile===CHAT_ROOM_PROFILE&&(!memberHistory||!memberHistory.isReady());
 const canPost=!!role&&!preparing&&(ready.length>0||role==='host'&&roomProfile===CHAT_ROOM_PROFILE&&!!selfId);
 $<HTMLButtonElement>('chat-send').disabled=!canPost;
 postAttachment.show(canPost&&!!keptPage?.accepts());
 composerNotice(role&&$('chat-name').getAttribute('aria-invalid')==='true'&&!person.postingAs()?personCopy.needed:!role||canPost?'':preparing?'Getting ready to post. Your draft will stay here.':'Waiting to connect before you can post.');
 const showRetry=!!role&&roomProfile===CHAT_ROOM_PROFILE&&(feed.canRetry(selfId,ready)||
   !!memberHistory&&feed.entries.some(e=>e.own&&feed.isSigned(e)&&ready.some(p=>!e.accepted.includes(p))));
 timelineView.setFeedNoticeVisible($('chat-retry-posts'),showRetry);
 const unsupported=[...peers.values()].filter(p=>p.roomChatVersion!==1).length,waiting=[...peers.values()].filter(p=>p.roomChatVersion===1&&!chatReady.has(p.id)).length;
 $('chat-status').textContent=config.memberHistory===1&&roomProfile===CHAT_ROOM_PROFILE&&(!memberHistory||!memberHistory.isReady())?'Preparing secure member posts. Your draft will be kept.':ready.length?`${ready.length} chat connection${ready.length===1?'':'s'} ready.${waiting?` ${waiting} connecting or unavailable.`:''}${unsupported?` ${unsupported} do not support chat.`:''}`:unsupported?'No chat connection ready; some participants do not support chat.':role==='host'&&roomProfile===CHAT_ROOM_PROFILE?'Post now; it can reach people when they join.':'Waiting for a chat connection.';
}
/** Nobody posts without a nickname. Asks for one in the composer and reports whether it had to. */
function nicknameNeeded(){if(person.postingAs())return false;person.ask();composerNotice(personCopy.needed);return true}
function composerNotice(text:string){
 const notice=$('composer-status');
 if(!notice)return;
 if(notice.textContent!==text)notice.textContent=text;
 notice.hidden=!text;
}
let peers=new Map<string,PeerInfo>(),peerStates=new Map<string,string>(),peersEnabled=false,processing=false,nextSequence:number|undefined,initAppended=false,wantsPlay=false,playing=false;
let pendingSignalBytes=0;
const pendingSignals=new Map<string,{items:unknown[];bytes:number;timer:ReturnType<typeof setTimeout>}>();
function forgetPending(id?:string){
 if(id===undefined){
  for(const pending of pendingSignals.values())clearTimeout(pending.timer);
  pendingSignals.clear();
  pendingSignalBytes=0;
  return;
 }
 const pending=pendingSignals.get(id);
 if(!pending)return;
 clearTimeout(pending.timer);
 pendingSignalBytes-=pending.bytes;
 pendingSignals.delete(id);
}
function queueAuthenticatedSignal(id:string,data:unknown){
 if(!/^[A-Za-z0-9_-]{16}$/.test(id))throw Error('Invalid participant reference');
 const size=JSON.stringify(data).length;
 let pending=pendingSignals.get(id);
 if(pendingSignalBytes+size>1024*1024)throw Error('Pending signal limit reached');
 if(!pending){pending={items:[],bytes:0,timer:setTimeout(()=>forgetPending(id),5000)};pendingSignals.set(id,pending)}
 if(pending.items.length>=32||pending.bytes+size>128*1024)throw Error('Pending signal limit reached');
 pending.items.push(data);pending.bytes+=size;pendingSignalBytes+=size;
}
let receivedObjects=0,publisherState='idle',playbackState='waiting',lastError='',headChain=Promise.resolve(),publishTimer:ReturnType<typeof setInterval>|undefined,stoppingPublisher:Promise<void>|undefined;
const waitingForPeerPath = new Set<string>();
let skippedConnectionOptions = 0;
let peerEvents:string[]=[],lastControlError='';
let testAudio:AudioContext|undefined,analyser:AnalyserNode|undefined,audioSignalPeak=0,audioToneDb=-120,syntheticCleanup:(()=>void)|undefined;

const deliveryHealth=createDeliveryHealth();
let health:Health={state:'Measuring',trend:'Unavailable'};
let demandSequence=-1,demandChangedAt=0;
function sampleDeliveryHealth(){
 if(role!=='viewer')return;
 const stats=activeStats(),raw=activeEngine()?.stats();
 const active=!!latestHead&&!latestHead.ended&&latestHead.expiresAtMs>=Date.now()&&performance.now()-demandChangedAt<=12000;
 const demand=independentViewer?.deliveryDemand() ?? (active ? combinedDemand([latestHead!.objects]) : undefined);
 health=deliveryHealth.sample({time:performance.now(),bytes:raw?.bytesReceived,buffer:stats?.bufferedSeconds,dropped:droppedFrames(player),paused:!wantsPlay,demand,sourceActive:!!independentViewer ? demand!==undefined : active});
 $('delivery-report').textContent=healthReport(health);
 $('delivery-suggestion').classList.toggle('hidden',health.state!=='Low and shrinking buffer');
}
const unifiedEntry=createUnifiedEntry();
function prepareRoomName(title?:string) {
 if(role||uiBusy)return false;
 const input=$<HTMLInputElement>('entry-room-name');
 if(title && input.value.trim() && input.value!==title)return false;
 if(title){
  input.value=title.slice(0,input.maxLength);
  input.dispatchEvent(new Event('input',{bubbles:true}));
 }
 unifiedEntry.start();
 input.focus({preventScroll:true});
 input.scrollIntoView({block:'center'});
 return true;
}
const sampleRoom=mountSampleRoom({start:()=>{prepareRoomName()}});
mountFootballGuide({
 origin:controlOrigin, setup:prepareRoomName,
 canHost:()=>!role && !!document.getElementById('entry-room-name')?.getClientRects().length,
});

const appTabs = createAppTabs({
 nav: $('se-tabs'), status: $('se-tabs-status'), badge: $('people-waiting'),
 home: $<HTMLDialogElement>('room-home-dialog'), people: $<HTMLDialogElement>('people-dialog'),
 peopleHeading: $('people-heading'), inRoomLabel: $('people-in-room'), requests: $('people-requests'),
 hereSection: $('people-here'), hereList: $('people-here-list'), hereQuiet: $('people-here-quiet'), quietLabel: hereCopy.quiet,
 here:()=>role?whoIsHere([...peers.values()].map(peer=>({id:peer.id,owner:peer.role==='host'})),feed.entries):null,
 view:()=>document.body?.dataset?.view, inRoom:()=>!!role, hosting:()=>role==='host',
 peopleLabel:()=>$('room-people').textContent||'', resumeRoom:()=>homeBrowser.resume(),
});
const chatPrivacy=bindChatPrivacyNotice($<HTMLDetailsElement>('home-chat-privacy'),$<HTMLDetailsElement>('composer-chat-privacy'));
const setUnifiedRoomName=(name:string)=>{reportRoomName=name;roomShell.name(name);updateAndroidKeeping()};
let authenticatedRoomTitle=false;
function message(text:string,error=false){const e=$('message');e.textContent=text;e.classList.toggle('hidden',!text);e.classList.toggle('error',error)}
function failure(error:unknown){lastError=error instanceof Error?error.message:'The operation failed';message(lastError,true)}
function send(value:unknown){if(ws?.readyState!==WebSocket.OPEN)throw Error('The room coordinator is unavailable');ws.send(JSON.stringify(value))}
function showBunnyStatus(){
 const panel=document.getElementById('live-bunny'),label=document.getElementById('live-bunny-status');
 const test=document.getElementById('live-bunny-test') as HTMLButtonElement|null;
 if(!panel||!label||!test)return;
 const state=role&&edgeRoom?.seedStatus();
 panel.hidden=!state;
 if(!state){test.hidden=true;label.textContent='';return;}
 const count=state.host?state.sent:state.received;
 const activity=count?(state.host?'sent ':'buffered ')+count+(count===1?' fragment':' fragments'):'';
 const summary=state.disabled?'Unavailable · using peers':
   state.trial==='queued'?'Waiting for the next eligible fragment':
   state.trial==='sending'?'Uploading a test fragment':
   activity||'Automatic · using peers';
 const next='Bunny · '+summary;
 if(label.textContent!==next)label.textContent=next;
 test.hidden=!state.canTest;
}
document.getElementById('live-bunny-test')?.addEventListener('click',()=>{
 if(role==='host')edgeRoom?.requestSeedTest();
 showBunnyStatus();
});
function display(){
 refreshAutomaticAnchoring();
 showBunnyStatus();
 const setting=$<HTMLSelectElement>('picture-preset');if(setting)setting.disabled=uiBusy||role==='host';
 const connected=[...peerStates].filter(([id,state])=>peers.has(id)&&state==='connected').length;
 const participants=role&&peersEnabled&&ws?.readyState===WebSocket.OPEN?peers.size+1:null;
 roomShell.presence(participants,connected);appTabs.sync();
 $('connection-state').textContent=connected?`${connected} peer connection${connected===1?'':'s'}`:'Finding a usable peer path';
 const stats=activeStats();$('buffer-state').textContent=stats?`${Number(stats.bufferedSeconds||0).toFixed(1)} seconds`:'Waiting for video';
 renderBroadcast(connected);
 roomShell.status(role);
 $('diagnostics').textContent=JSON.stringify(snapshot(),null,2);
}
// A successful room join and a usable peer path are separate milestones.
// The player may have automatic preparation off and never emit a new status.
function clearClipRoomWait(){
 if(roomProfile!==CHAT_ROOM_PROFILE||viewer.suspended||ws?.readyState!==WebSocket.OPEN)return;
 if($('watch-status')?.textContent===CLIP_ROOM_WAIT&&$('stream-status')?.textContent===CLIP_ROOM_WAIT)
  streamStatus('Reconnected.');
}
function showSession(){
 directorScroll.write(writeSession);
 transferDashboard?.resume();
}
function writeSession(){
 if(!role)return;
 $('home-ended-notice').hidden=true;
 renderRoomProgramme();
 sampleRoom?.leave();unifiedEntry.room();
 roomShell.enter(role,roomProfile===CHAT_ROOM_PROFILE);
 clearClipRoomWait();
 $('room-live-waiting').hidden=role!=='viewer'||roomProfile!==CHAT_ROOM_PROFILE;
 updateUnifiedInvite();
 renderClips();display();
}
async function linkPeer(peer:PeerInfo){
 const generation=session,transport=activeEngine();if(!peersEnabled||!transport||peer.id===selfId)return;
 const wasMember=peers.has(peer.id);
 peers.set(peer.id,peer);peerStates.set(peer.id,'connecting');if(!wasMember)display();renderFeed();
 const current=()=>generation===session&&peersEnabled&&activeEngine()===transport&&peers.get(peer.id)===peer;
 try{
  await transport.connect(peer.id,selfId<peer.id);
  if(!current())return;
  const pending=pendingSignals.get(peer.id);forgetPending(peer.id);
  if(pending)for(const data of pending.items){if(!current())return;await transport.handleSignal(peer.id,data);}
  if(!current())return;display();independentViewer?.pump();
 }catch(error){if(current())throw error;}
}
type PreservedRoom = {
 roomId:string;
 sourceKey:string;
 owner:typeof retainedOwner;
 bridge:typeof retainedAudio
};
type RoomConnectionInfo = {renewingPage?:true;page?:PageConnection;pageTitle?:string;roomId:string;token:string;sourceKey:string;profile?:RoomProfile;newListing?:NewListing;expectedExpiresAt?:number;expectedDeadlineMono?:number;resume?:boolean;restoreOwner?:boolean};
type ReadyRoomSocket = {socket:WebSocket; ticket?:string; welcome:RecoveryWelcome; switching?:true};
function roomAuthentication(info:RoomConnectionInfo, newRole:'host'|'viewer', forwarding:boolean, viewerKey:string) {
 const {roomId,token,sourceKey,profile}=info;
 return JSON.stringify({type:'auth',roomId,token,sourceKey,forwarding,...(config.membershipPages===1?{membershipPages:1}:{}),...(config.roomChatVersion===1?{roomChatVersion:1}:{}),
  ...(newRole==='viewer'&&config.roomSharing===1&&!config.socketAuth?{resume:info.resume===true}:{}),
  ...(newRole==='viewer'&&(config.viewerResume||config.approvalEntry===1)&&!config.socketAuth&&viewerKey?{viewerSessionKey:viewerKey}:{}),...(profile?{profile}:{})});
}
const interruptedRoomSockets=new WeakSet<WebSocket>();
let deviceSocket:WebSocket|undefined;
const signalUrl=()=>config.signalUrl || new URL(config.signalPath!,location.href).href.replace(/^http/,'ws');
async function requestRoomTicket(info:RoomConnectionInfo,newRole:'host'|'viewer',forwarding:boolean,viewerKey:string,signal:AbortSignal){
 const {response,data}=await roomRequest('/api/socket-ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
   roomId:info.roomId,token:info.token,sourceKey:info.sourceKey,forwarding,...(config.membershipPages===1?{membershipPages:1}:{}),...(config.roomChatVersion===1?{roomChatVersion:1}:{}),
   ...(newRole==='viewer'&&config.roomSharing===1?{resume:info.resume===true}:{}),
   ...(newRole==='viewer'&&(config.viewerResume||config.approvalEntry===1)&&viewerKey?{viewerSessionKey:viewerKey}:{}),...(info.profile?{profile:info.profile}:{})
 })},signal);
 if(!response.ok)throw new RoomTicketError(response.status,data.error||'The room invitation is unavailable',data.code);
 if(typeof data.ticket!=='string'||!data.ticket)throw Error('Missing room connection ticket');
 return data.ticket as string;
}
class RoomTicketError extends Error {constructor(readonly status:number,message:string,readonly code?:string){super(message)}}
function terminalRoomTicket(error:RoomTicketError){return [401,403,404,410].includes(error.status)&&!['room-full','owner-active'].includes(error.code??'')}

function retireDeniedRecovery(status:number,expectedRoom:string){
 if(![401,403,404,410].includes(status)||roomId!==expectedRoom)return;

 if(ws&&interruptedRoomSockets.delete(ws))activeEngine()?.close();
}

// Keep already admitted peers while the coordinator is unreachable. A replacement
// socket must authenticate and present a compatible welcome before handover. Normal leaves,
// authority denials and genuine peer departures keep their existing teardown paths.
async function withRecoverySocket(info:RoomConnectionInfo,newRole:'host'|'viewer',forwarding:boolean,viewerKey:string,
                                 replace:(prepared?:ReadyRoomSocket)=>Promise<void>){
 const previous=ws, generation=session, signal=controller.signal;
 const canKeepPeer=!!previous&&interruptedRoomSockets.has(previous)&&peersEnabled&&hasUsablePeer();
 const savedGuest=newRole==='viewer'&&!!info.page&&!!previous;
 if((!canKeepPeer&&!savedGuest)||!previous||info.profile!==CHAT_ROOM_PROFILE||info.roomId!==roomId||info.sourceKey!==sourceKey||!localSocialPlaybackCurrent())return replace();
 const previousEngine=activeEngine();
 const sameRoom=()=>!signal.aborted&&generation===session&&ws===previous&&role===newRole&&roomId===info.roomId&&
    sourceKey===info.sourceKey&&(newRole!=='host'||!hostLeavePending);
 let socket:WebSocket|undefined,welcome:RecoveryWelcome|undefined;
 try{
   // Check before a replacement welcome can revoke old membership. The head
   // request is bounded; handover itself performs no asynchronous work.
   const continuity=newRole==='viewer'&&info.page?await keptPage?.prepareContinuity(info.page,signal):undefined;
   if(!canKeepPeer&&!continuity)return replace();
   if(!sameRoom())throw new DOMException('Room reconnection cancelled','AbortError');
   const ticket=config.socketAuth==='ticket'?await requestRoomTicket(info,newRole,forwarding,viewerKey,signal):undefined;
   if(!sameRoom())throw new DOMException('Room reconnection cancelled','AbortError');
   socket=new WebSocket(signalUrl(),ticket?['semk2',ticket]:undefined);
   await awaitOpenRecoverySocket(socket,signal);
   if(!sameRoom()||!localSocialPlaybackCurrent())throw new DOMException('Room reconnection cancelled','AbortError');
   const candidate=socket;
   welcome=await awaitRecoveryWelcome(candidate,signal,info,newRole,
    ()=>candidate.send(roomAuthentication(info,newRole,forwarding,viewerKey)),
    status=>{
     if(!sameRoom())return;
     if(status==='denied')retireDeniedRecovery(403,info.roomId);
     // A generic policy failure fences peer service while a fresh ticket is sought.
     else if(interruptedRoomSockets.delete(previous))previousEngine?.close();
    },
    (id,revision)=>{if(sameRoom()&&peers.has(id)&&revision>Math.max(membershipFloor,membershipRevisions.get(id)??0))previousEngine?.closePeer(id)});
   if(!sameRoom()||!localSocialPlaybackCurrent()||candidate.readyState!==WebSocket.OPEN)throw new DOMException('Room reconnection cancelled','AbortError');
   continuity?.();
   // The new membership is authoritative. Retire every old lane before teardown can
   // await pending disk or player work, including peers missing from the new roster.
   interruptedRoomSockets.delete(previous);
   viewer.suspend();
   previousEngine?.close('reconnect');
   await replace({socket:candidate,ticket,welcome});
 }catch(error){
   if(newRole==='host'&&error instanceof RoomAdmissionError){
     const expired=error.code==='room-expired';
     throw new RoomTicketError(expired?410:403,error.message,error.code);
   }
   if(error instanceof RoomTicketError&&sameRoom()&&terminalRoomTicket(error))retireDeniedRecovery(error.status,info.roomId);
   throw error;
 }finally{welcome?.dispose();if(socket&&ws!==socket)socket.close()}
}
async function connectRoom(info:RoomConnectionInfo,newRole:'host'|'viewer',forwarding=true,signal=controller.signal,retry?:{attempted:boolean;viewerKey:string},preserved?:PreservedRoom,prepared?:ReadyRoomSocket){
 if(signal.aborted)throw abortReason(signal);
 const generation=session,joinViewerKey=retry?.viewerKey??viewerSessionKey;role=newRole;roomId=info.roomId;token=info.token;sourceKey=info.sourceKey;roomProfile=info.profile;feed.setSigner(undefined,undefined,config.memberHistory===1&&roomProfile===CHAT_ROOM_PROFILE);
 clipStartupModeForRoom='baseline';
 let earlyDescription:ReturnType<typeof createEarlyDescription>|undefined;
 let disposeOutgoing=()=>{},disposeKeepalive=()=>{},disposeIce=()=>{};let iceConfig:ReturnType<typeof createRoomIceConfig>|undefined;let ticket:string|undefined,socket:WebSocket|undefined,joined=false,welcomeSeen=false,joinFailed=false,headFlushing=false,membershipBroken=false,opened=false,receivedBeforeOpen=false;
 // Before welcome the cloud may deliver control messages out of order. Bound
 // storage to 64 messages and 1 MiB (14 lane signals plus signed heads), while
 // the existing 15-second join deadline bounds how long it can remain owned.
 const {count:MAX_STAGED_MESSAGES,bytes:MAX_STAGED_BYTES,frame:MAX_CONTROL_BYTES}=STARTUP_CONTROL_LIMITS;
 let rosterRefresh:{revision:number;reader:ReturnType<typeof createRoomMembershipReader>}|undefined;
 let titleRevision=-1;
 function applyRoomTitle(value:unknown){
  const title=readRoomTitle(value);
  if(!title||title.revision<=titleRevision)return undefined;
  titleRevision=title.revision;
  authenticatedRoomTitle=true;
  setUnifiedRoomName(title.name);
  return title.name;
 }
 let pagedWelcome:{message:any;reader:ReturnType<typeof createRoomMembershipReader>}|undefined;
 const staged:{message:any;size:number}[]=[],headQueue:{head:LiveHead;size:number}[]=[];
 let stagedBytes=0,headBytes=0;
 const sizeOf=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length;
 const enqueueHead=(head:LiveHead)=>{const size=sizeOf(head);if(size>MAX_CONTROL_BYTES||headQueue.length>=MAX_STAGED_MESSAGES||headBytes+size>MAX_STAGED_BYTES)throw Error('Room startup control limit exceeded. Rejoin live.');headQueue.push({head,size});headBytes+=size;};
 const queueBeforeWelcome=(message:any,size:number)=>{if(!['peer-joined','peer-left','signal','head'].includes(message.type))throw Error('Unexpected room startup message. Rejoin live.');if(size>MAX_CONTROL_BYTES||staged.length>=MAX_STAGED_MESSAGES||stagedBytes+size>MAX_STAGED_BYTES)throw Error('Room startup control limit exceeded. Rejoin live.');staged.push({message,size});stagedBytes+=size;};
 try{
 if(prepared)ticket=prepared.ticket;
 else if(config.socketAuth==='ticket'){
  ticket=await requestRoomTicket(info,newRole,forwarding,joinViewerKey,signal);
  if(generation!==session)throw new DOMException('Join cancelled','AbortError');
 }
 const activeSocket=socket=ws=prepared?.socket??new WebSocket(signalUrl(),ticket?['semk2',ticket]:undefined),sessionSignal=controller.signal;
 cloudLadderControl?.close();const ladderControl=cloudLadderControl=createMediaLadderControlClient(message=>activeSocket.send(JSON.stringify(message)),()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN);sessionSignal.addEventListener('abort',()=>ladderControl.close(),{once:true});
 let adoptingPreparedRoom=!!prepared;
 const requireCurrentPreparedRoom=(expiresAtMs:number)=>{
  if(!prepared)return;
  if(signal.aborted||generation!==session||ws!==activeSocket)throw new DOMException('Join cancelled','AbortError');
  if(activeSocket.readyState!==WebSocket.OPEN)throw Error('The room connection closed');
  if(!Number.isSafeInteger(expiresAtMs)||expiresAtMs<=Date.now()||
    (!prepared.switching&&!socialPlaybackAuthority.valid(info.roomId,info.sourceKey)))throw Error('Room access has expired.');
 };
 const sharedSender=roomProfile===CHAT_ROOM_PROFILE?createSharedSendArbiter():undefined;
 const outgoing=createSignalQueue({signal,current:()=>generation===session&&ws===activeSocket&&peersEnabled,send:wire=>{if(activeSocket.readyState!==WebSocket.OPEN)throw Error('closed');activeSocket.send(wire)},error:(text,detail)=>{if(generation===session&&ws===activeSocket)outgoingSignalFailure(text,detail)}});
 const disposeSessionSender=()=>sharedSender?.close();sessionSignal.addEventListener('abort',outgoing.dispose,{once:true});sessionSignal.addEventListener('abort',disposeSessionSender,{once:true});disposeOutgoing=()=>{outgoing.dispose();disposeSessionSender();sessionSignal.removeEventListener('abort',outgoing.dispose);sessionSignal.removeEventListener('abort',disposeSessionSender)};
 let abortJoin=()=>{};
 await limit(new Promise<void>((resolve,reject)=>{
  abortJoin=()=>{if(!joined)joinFailed=true;reject(abortReason(signal));activeSocket.close()};
  signal.addEventListener('abort',abortJoin,{once:true});if(signal.aborted)abortJoin();
  const authenticate=()=>{if(signal.aborted||generation!==session||ws!==activeSocket){abortJoin();return}opened=true;activeSocket.send(roomAuthentication(info,newRole,forwarding,joinViewerKey))};
  if(!prepared)activeSocket.onopen=authenticate;
  activeSocket.onerror=()=>{if(ws!==activeSocket)return;if(!joined)joinFailed=true;reject(ticket&&!opened&&!receivedBeforeOpen?new TicketUpgradeError('Could not connect to the room service'):Error('Could not connect to the room service'))};
  activeSocket.onclose=event=>{if(ws!==activeSocket)return;if(deviceSocket===activeSocket){deviceSocket=undefined;roomDevices?.interrupt();}reachNotice.reset();ladderControl.close();display();
   hostSharing.disconnect(activeSocket);
   const socialSession=joined&&generation===session&&!leaving&&roomProfile===CHAT_ROOM_PROFILE;
   const keepPeers=socialSession&&([1006,1011,1012,1013].includes(event?.code)||event?.code===4001&&interruptedRoomSockets.has(activeSocket))&&localSocialPlaybackCurrent()&&hasUsablePeer();
   if(joined&&newRole==='host'&&generation===session&&!leaving)hostRoomAccess.disconnect();
   if(keepPeers)interruptedRoomSockets.add(activeSocket);
   else if(socialSession)activeEngine()?.close();
   clipStartupModeForRoom='baseline';manifestDiscovery=undefined;selectedMediaShare?.authorityChanged();writingHistory?.close();writingHistory=undefined;memberHistory?.close();memberHistory=undefined;suspendMemberHistory(feed,config.memberHistory===1&&roomProfile===CHAT_ROOM_PROFILE);automaticFollowing.update(false);disposeIce();disposeKeepalive();
   // Signalling has stopped. Existing RTC object lanes still need their shared
   // sender until the authenticated session ends or the peer actually leaves.
   if(keepPeers)outgoing.dispose();else disposeOutgoing();
   if(!joined)joinFailed=true;if(signal.aborted){reject(abortReason(signal));return}if(generation!==session||leaving){reject(new DOMException('Join cancelled','AbortError'));return}if(!joined&&ticket&&!opened&&!receivedBeforeOpen){reject(new TicketUpgradeError('Could not connect to the room service'));return}if(joined&&newRole==='viewer'&&config.viewerResume)scheduleRecovery();else if(joined&&newRole==='host'&&storyOwner&&moments.active)storyConnection.lost();else if(joined&&newRole==='host'&&roomProfile===CHAT_ROOM_PROFILE)reconnectIdleHost();else if(joined)message(roomProfile===CHAT_ROOM_PROFILE?'The room lost its connection. Open Room settings to reconnect.':'The room connection was interrupted. Existing verified playback may continue; use Rejoin live if it stops.',true);reject(Error('The room connection closed'))};
  function removeRoomPeer(id:string){
   videoReport.forget(id);
   manifestDiscovery?.forget(id);
   archiveChatState(id,false);
   archiveSession?.forgetPeer(id);
   liveAudioRoom?.forgetPeer(id);
   programmePositions.forgetPeer(id);
   audioAssets.forgetPeer(id);
   replays.forgetPeer(id);
   transcripts.forgetPeer(id);
   commentary.forgetPeer(id);
   clipCaptions.forgetPeer(id);
   clips.forgetPeer(id);
   stills.forgetPeer(id);
   programmeStills.forgetPeer(id);
   matchRoom.forgetPeer(id);
   roomMessages.forget(id);reachNotice.forget(id);
   feed.unready(id);
   chatReady.delete(id);
   roomDevices?.forget(id);
   peers.delete(id);voice.peerGone(id);desk.peerGone(id);
   peerStates.delete(id);
   laneStates.delete(id);
   forgetPending(id);
   renderFeed();
   if(peersEnabled)activeEngine()?.closePeer(id);
   if(healthyEmptyChat())cancelRecoveryTimer();
   display();
  }
  function addRoomPeer(peer:PeerInfo){
   archiveSession?.acceptPeer(peer);
   if(peersEnabled)return linkPeer(peer);
   peers.set(peer.id,peer);display();
  }
  const receive=async(event:MessageEvent<string>)=>{if(!opened)receivedBeforeOpen=true;await(async()=>{
   if(generation!==session||ws!==activeSocket||membershipBroken||signal.aborted||joinFailed)return;
   let m=JSON.parse(event.data);if(!m||typeof m!=='object'||Array.isArray(m))throw Error('Invalid room message');if(m.type==='error'){if(!joined&&preserved&&isRecoveryAccessDenied(m.code))retireDeniedRecovery(403,info.roomId);lastControlError=m.message==='Control request rejected'?'Control request rejected':'other';if(!joined&&m.code==='link-unavailable')throw new RoomTicketError(403,'This room link is unavailable.',m.code);if(!joined&&m.code==='invitation-gone')throw new RoomTicketError(404,invitationCopy.gone,m.code);if(!joined&&m.code==='invitation-used')throw new RoomTicketError(403,m.message||'This invitation has been used.',m.code);if(!joined&&m.code==='room-expired')throw new RoomTicketError(410,'This room has expired.',m.code);if(!joined&&isRecoveryAccessDenied(m.code))throw new RoomTicketError(403,'Room access ended.',m.code);if(!joined&&m.code==='room-sharing-stopped')throw new RoomTicketError(410,'The host has stopped sharing.',m.code);if(!joined&&['room-host-away','room-waiting-for-share'].includes(m.code))throw new RoomTicketError(503,m.message,m.code);if(!joined&&['owner-active','room-full','room-unavailable'].includes(m.code))throw new RoomTicketError(403,m.message||'Room request rejected',m.code);throw Error(m.message||'Room request rejected')}
   if(joined&&m.type==='pong'&&deviceSocket===activeSocket){roomDevices?.pong(activeSocket);return;}
   if(m.type==='device-removed'&&m.roomId===info.roomId&&info.page?.deviceId){
    if(!joined)throw new RoomTicketError(403,'Pairing ended.','link-unavailable');
    inviteEntryAttempt++;cancelRecovery();viewerSessionKey='';lastInvitation='';
    const removed=roomDevices?.removed(info.page);
    await leave(false,false,false,false,true);
    await removed?.catch(()=>{});
    showEndedRoomHome('link-unavailable');
    $('home-ended-notice').textContent='This device is no longer paired.';
    void roomDevices?.refreshHome();
    return;
   }
   if(m.type==='page-deleted'&&m.roomId===info.roomId&&info.page){
    if(info.page.deviceId)void roomDevices?.removed(info.page).catch(()=>{});
    if(!joined)throw new RoomTicketError(410,'This room has been deleted.','page-deleted');
    inviteEntryAttempt++;cancelRecovery();viewerSessionKey='';lastInvitation='';
    try{clearDirectViewerSession(sessionStorage)}catch{}
    await leave(false,false,false,false,true);
    showEndedRoomHome('page-deleted');
    return;
   }
   if(m.type===undefined)throw Error(classifyUntypedMessage(m));
   if(m.type==='room-sharing'){
    if(hostSharing.acknowledge(activeSocket,m.state,m.sequence)&&config.roomAwayListing===1)void hostRoomAccess.refreshAvailability();
    return;
   }
   if(welcomeSeen&&ladderControl.receive(m))return;
   let assembledMembership=false;
   if(!welcomeSeen&&m.type==='membership-page'){
    if(!pagedWelcome||sizeOf(m)>MAX_CONTROL_BYTES)throw Error('Invalid room membership page. Rejoin live.');
    const roster=pagedWelcome.reader.receive(m);
    if(!roster)return;
    m={...pagedWelcome.message,peers:roster};
    pagedWelcome=undefined;assembledMembership=true;
   }
   if(!welcomeSeen&&m.type!=='welcome'){queueBeforeWelcome(m,sizeOf(m));return;}
   if(m.type==='welcome'){
    if(welcomeSeen||pagedWelcome)throw Error('Duplicate room welcome. Rejoin live.');
    requireCurrentPreparedRoom(m.expiresAtMs);
    if(m.sourceKey!==sourceKey||m.roomId!==roomId||m.role!==newRole)throw Error('The invitation does not match this source');
    if(m.profile!==roomProfile)throw Error('This invitation uses a different room mode. Open its original invitation.');
    if(info.expectedExpiresAt!==undefined&&(m.expiresAtMs!==info.expectedExpiresAt||m.expiresAtMs<=Date.now()||
       (info.expectedDeadlineMono!==undefined&&performance.now()>=info.expectedDeadlineMono)))
     throw new RoomTicketError(410,'That room has ended.','room-expired');
    if((m.participants!==undefined||m.membershipPages!==undefined)&&!assembledMembership){
     if(m.membershipPages!==undefined&&(!config.membershipPages||sizeOf(m)>MAX_CONTROL_BYTES))
      throw Error('Invalid room membership welcome. Rejoin live.');
     const reader=createRoomMembershipReader(m);
     if(!reader.result()){pagedWelcome={message:m,reader};return;}
    }
    welcomeSeen=true;
    if(roomProfile===CHAT_ROOM_PROFILE&&(m.head!==null||staged.some(item=>item.message.type==='head')))throw Error('Unexpected media in chat room.');
    if(roomProfile===CHAT_ROOM_PROFILE)clipStartupModeForRoom=clipStartupMode(m,location.search);
    if(roomProfile===CHAT_ROOM_PROFILE&&m.descriptionRelay===1){
     const observe=(phase:string,clipId?:string)=>window.dispatchEvent(new CustomEvent('same-end-early-description',{detail:{phase,at:performance.now(),...(clipId?{clipId}:{})}}));
     observe('welcome');
     earlyDescription=createEarlyDescription({roomId,sourceKey,expiresAtMs:m.expiresAtMs,role:newRole,enabled:true,lookup:new URL(location.href).searchParams.get('earlyDescription')!=='off',current:()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN&&!signal.aborted&&!membershipBroken,send:frame=>activeSocket.send(JSON.stringify(frame)),ingest:card=>clips.ingestDescription(card),observe});
     earlyDescription.start();
    }
    iceConfig=createRoomIceConfig(m,()=>{if(generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN)activeSocket.send(JSON.stringify({type:'ice-config-request'}))});disposeIce=()=>{iceConfig?.close();sessionSignal.removeEventListener('abort',disposeIce)};sessionSignal.addEventListener('abort',disposeIce,{once:true});m.iceServers=iceConfig.pool;selfId=m.selfId;renderFeed();roomIceServers=m.iceServers;if(roomProfile===CHAT_ROOM_PROFILE){archiveStart=undefined}const peerOptions:PeerOptions={selfId,roomId,sharedSender,chatAllowed:id=>config.roomChatVersion===1&&peers.get(id)?.roomChatVersion===1,onChatState:(id,ready)=>{if(generation!==session||!peers.has(id))return;reachNotice.forget(id);if(ready){chatReady.add(id);voice.peerReady(id);desk.peerReady(id);keptPage?.replica?.ready(id);sendPlaybackReport(id);if(waitingForPeerPath.has(id))renderRoomPeerLabel();manifestDiscovery?.peerReady(id);archiveChatState(id,true);if(roomProfile===CHAT_ROOM_PROFILE){feed.ready(id,selfId);memberHistory?.ready(id);writingHistory?.ready(id)}if(roomProfile===CHAT_ROOM_PROFILE){liveAudioRoom?.ready(id);programmePositions.ready(id);audioAssets.ready(id);clips.ready(id);clipCaptions.ready(id);stills.ready(id);programmeStills.ready(id);matchRoom.ready(id);commentary.ready(id);if(newRole==='host'||peers.get(id)?.role==='host')replays.ready(id)}if(roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN)cancelRecoveryTimer()}else{manifestDiscovery?.forget(id);archiveChatState(id,false);chatReady.delete(id);voice.peerGone(id);keptPage?.replica?.forget(id);roomDevices?.forget(id);writingHistory?.forget(id);videoReport.forget(id);commentary.forgetPeer(id);programmeStills.forgetPeer(id);feed.unready(id);roomMessages.forget(id);if(roomProfile===CHAT_ROOM_PROFILE&&newRole==='viewer'&&peers.size&&!hasUsablePeer())scheduleRecovery()}if(roomProfile===CHAT_ROOM_PROFILE)renderClips();renderFeed()},onChatMessage:(id,raw)=>{const p=peers.get(id);if(generation===session&&p&&chatReady.has(id)){if(roomProfile===CHAT_ROOM_PROFILE&&voice.receive(id,raw))return;if(roomProfile===CHAT_ROOM_PROFILE&&desk.receive(id,raw))return;if(roomProfile===CHAT_ROOM_PROFILE&&keptPage?.replica?.receive(id,raw))return;if(roomProfile===CHAT_ROOM_PROFILE&&videoReport.receive(id,raw))return;if(manifestDiscovery?.receive(id,raw))return;const progressed=roomProfile===CHAT_ROOM_PROFILE&&(writingHistory?.receive(id,raw)||memberHistory?.receive(id,raw)||archiveReceive(id,raw)||!!liveAudioRoom?.receive(id,raw)||programmePositions.receive(id,raw)||audioAssets.receive(id,raw)||replays.receive(id,raw)||stills.receive(id,raw)||programmeStills.receive(id,raw)||matchRoom.receive(id,raw)||transcripts.receive(id,raw)||commentary.receive(id,raw)||clipCaptions.receive(id,raw)||clips.receive(id,raw)||exportPermissions.receive(id,raw))?false:feed.receive(id,p.role,raw);if(progressed&&roomProfile===CHAT_ROOM_PROFILE)recoveryAttempts=0}},iceServers:m.iceServers,canServe:()=>roomProfile===CHAT_ROOM_PROFILE||newRole==='host'||forwarding,...(roomProfile===CHAT_ROOM_PROFILE?{cacheTtlMs:Math.min(ROOM_LIFETIME_MS,m.expiresAtMs-Date.now()),expireInit:true,cacheEviction:'lru' as const,preferUploadObject:uploadObjectPriority,canServeHash:(hash:string,peerId:string)=>!!keptPage?.offers(hash,peerId)||(newRole==='host'||selectedForwarding())&&(!!keptPage?.replica?.canServeHash(hash,peerId)||audioAssets.canServeHash(hash)||clips.canServeHash(hash)||stills.canServeHash(hash)||programmeStills.canServeHash(hash)),authorizeObject:(hash:string,peerId:string)=>keptPage?.replica?.canServeHash(hash,peerId)?keptPage.replica.authorizeObject(hash,peerId):(newRole==='host'||selectedForwarding())&&audioAssets.canServeHash(hash)?audioAssets.authorizeObject(hash):(newRole==='host'||selectedForwarding())&&programmeStills.canServeHash(hash)?programmeStills.authorizeObject(hash):(newRole==='host'||selectedForwarding())&&stills.canServeHash(hash)?stills.authorizeObject(hash):(newRole==='host'||selectedForwarding())&&clips.canServeHash(hash)?clips.authorizeObject(hash):Promise.resolve(false),loadObject:(hash:string,peerId:string)=>keptPage?.replica?.canServeHash(hash,peerId)?keptPage.replica.loadObject(hash,peerId):(newRole==='host'||selectedForwarding())&&programmeStills.canServeHash(hash)?programmeStills.loadObject(hash):(newRole==='host'||selectedForwarding())&&stills.canServeHash(hash)?stills.loadObject(hash):(newRole==='host'||selectedForwarding())&&clips.canServeHash(hash)?clips.loadObject(hash):Promise.resolve(undefined)}:{}),onSignalError:()=>{if(generation===session&&ws===activeSocket)failure(Error('A peer connection could not be set up. If it stays disconnected, rejoin the room.'))},sendSignal:(to,data,current)=>{const member=peers.get(to);if(generation===session&&ws===activeSocket&&peersEnabled&&member)outgoing.enqueue(to,data,()=>peers.get(to)===member&&(!current||current()))},onState:(id,state,detail)=>{if(generation!==session||!peers.has(id))return;peerStates.set(id,state);const states=['new','connecting','connected','disconnected','failed','closed'],reasons=['closed','duplicate control','control closed','control error','chat closed','failed','offer failed','signalling failed','transfer failed','slot unavailable','unexpected ack','unexpected generation','bad frame','slot closed','object unavailable','peer timeout'];peerEvents.push((states.includes(state)?state:'other')+(detail?':'+(reasons.includes(detail)?detail:'other'):''));if(peerEvents.length>32)peerEvents.shift();display();if(state==='connected'&&hasUsablePeer()){if(!pictureTimer&&(roomProfile!==CHAT_ROOM_PROFILE||ws?.readyState===WebSocket.OPEN))cancelRecoveryTimer();markStableLater()}else if(newRole==='viewer'&&['failed','closed','disconnected'].includes(state)&&!hasUsablePeer())scheduleRecovery();if(state==='connected')void processActiveMedia().catch(error=>{if(generation===session)failure(error)})},onStats:()=>{if(generation===session)display()},maxObjectBytes:8*1024*1024,maxCacheBytes:64*1024*1024};
    if(roomProfile===CHAT_ROOM_PROFILE){
      const current=()=>generation===session&&ws===activeSocket&&Date.now()<m.expiresAtMs&&!sessionSignal.aborted&&localSocialPlaybackCurrent()&&
        (activeSocket.readyState===WebSocket.OPEN||interruptedRoomSockets.has(activeSocket));
      peerOptions.liveControl={yieldDuplicateSourceCopies:newRole==='host',serialServing:()=>newRole==='host'&&!!edgeRoom?.shortOfUpload(),isStreamHash:hash=>!!edgeRoom?.canServe(hash),preferredReceiver:id=>peers.get(id)?.forwarding===true,urgent:(hash,id)=>!!edgeRoom?.urgent(hash,id),defer:(hash,id)=>!!edgeRoom?.defer(hash,id),maxServing:edgeConfig.swarm.serveAtOnce,allowed:id=>current()&&peers.has(id),onReady:(id,up)=>edgeRoom?.readyPeer(id,up),onMessage:(id,msg)=>edgeRoom?.message(id,msg)};
      peerOptions.maxCacheBytes=edgeConfig.devices[edgeDevice()].cacheBytes;
      peerOptions.liveInitHash=()=>edgeRoom?.liveInitHash();
      peerOptions.isLiveReceiveHash=hash=>!!edgeRoom?.isLiveObject(hash);
      peerOptions.isUrgentLiveReceiveHash=hash=>!!edgeRoom?.isUrgentLiveObject(hash);
      peerOptions.keepLiveRelayRequest=(hash,id)=>!!edgeRoom?.keepLiveRelayRequest(hash,id);
      const earlier=peerOptions.canServeHash!,authorize=peerOptions.authorizeObject!,priority=peerOptions.preferUploadObject!;
      peerOptions.canServeHash=(hash,peer)=>!!edgeRoom?.canServe(hash,peer)||earlier(hash,peer);
      peerOptions.authorizeObject=(hash,peer)=>edgeRoom?.canServe(hash,peer)?Promise.resolve(true):authorize(hash,peer);
      peerOptions.preferUploadObject=(hash,peer)=>!!edgeRoom?.canServe(hash,peer)||priority(hash,peer);
    }
    if(roomProfile===CHAT_ROOM_PROFILE){const deliverySink=roomDelivery.renewEngine();peerOptions.onDelivery=observation=>{if(generation===session&&ws===activeSocket)deliverySink.consume(observation)}}
    if(roomProfile===INDEPENDENT_AUDIO_PROFILE)independentEngine=createPeerEngineV2({...peerOptions,onLaneState:(id,track,state)=>{if(generation!==session||!peers.has(id))return;const lanes=laneStates.get(id)||{};lanes[track]=state;laneStates.set(id,lanes);}});else engine=createPeerEngine({...peerOptions,measuredSupplierSelection:roomProfile===CHAT_ROOM_PROFILE,
     ...(roomProfile===CHAT_ROOM_PROFILE?{allowLinkRepair:(id:string)=>generation===session && peersEnabled && ws===activeSocket &&
      activeSocket.readyState===WebSocket.OPEN && Date.now()<m.expiresAtMs && peers.has(id)}:{})});
    if(roomProfile===CHAT_ROOM_PROFILE){
     const device=edgeDevice();
     const guestIntent=newRole==='viewer'?(guestPictureIntent??={paused:false,muted:true}):undefined;
     edgeRoom=createEdgeStreamRoom({roomId,sourceKey,selfId,engine:engine!,config:edgeConfig,device,privateKey:newRole==='host'?sourcePrivate:undefined,
       webSource:liveWebSource(newRole==='host',sessionSignal),
       setPictureBits:bits=>clipPictureRate.set(bits),
       current:()=>generation===session&&ws===activeSocket&&!sessionSignal.aborted&&Date.now()<m.expiresAtMs&&localSocialPlaybackCurrent()&&
         (activeSocket.readyState===WebSocket.OPEN||interruptedRoomSockets.has(activeSocket)),
       isHost:id=>peers.get(id)?.role==='host',forward:edgeForwarding,forwards:id=>peers.get(id)?.forwarding===true,firstCopyVisible:()=>!document.hidden,
       hasAudience:()=>peers.size>0,hasMember:id=>peers.has(id),
       openPicture:()=>edgePlayer=createStreamViewer({element:$<HTMLVideoElement>('room-live-video'),config:edgeConfig,device,guestIntent,postPlaying:!!savedPlaying||!!playingPost(),
         bitsPerSecond:edgeConfig.renditions.video360.bitsPerSecond+edgeConfig.renditions.sound96.bitsPerSecond,
         onChange:s=>{updatePictureBreakAudio(s);setPictureDeliveryPriority(s)},
         // The device sharing a camera must not play the room's sound back into its own microphone.
         onSoundChange:value=>{if(value&&(role==='host'&&cameraLike()&&moments.active||guestCameraOnAir())){edgePlayer?.mute();clipNotice('Picture sound stays off on the device that is sharing a camera.');return}edgeAudible=value;syncProgrammeOutputMute();},
         onBreakChange:pictureBreakSound,postCount:()=>document.querySelectorAll('[data-entry-type]').length,
         storage:{read:()=>{try{return localStorage.getItem('same-end-picture-break')}catch{return null}},write:value=>{try{localStorage.setItem('same-end-picture-break',value)}catch{/* asked again next time */}}}})});
     if(newRole==='host')edgeCapture.attach(edgeRoom);
     audioPolicy=new LiveAudioRenditionPolicy(config.audioDeliveryPolicy, config.testMode);audioControlCost.reset();lastActiveAudioProfile=undefined;
     let room:ReturnType<typeof createLiveAudioRoom>;

     room=createLiveAudioRoom({sharedSender,selfId,roomId,sourceKey,iceServers:m.iceServers,privateKey:newRole==='host'?sourcePrivate:undefined,enableRenditions:false,compactAudioHeads:true,legacyHeadIntervalMs:()=>edgeRoom?.sharingPicture()?2000:0,onPublishedArchiveObject:(event,current)=>archiveController?.captureObject(event.group,event.map,event.descriptor,event.bytes,current),onArchiveTerminal:(group,map,_init,final,state,current)=>archiveController?.captureTerminal(group,final?packAudioRenditionDescriptor(final,group.profile==='legacy'?'aac96':group.profile,map) as AudioMediaTuple:null,state,current),send:roomMessages.send,current:()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN,canForward:()=>newRole==='host'||selectedForwarding(),onDelivery:event=>{if(generation===session&&liveAudioRoom===room){audioPolicy?.observe(event);noteRemoteAudioDelivery(event)}},onControlReceived:bytes=>{if(generation===session&&liveAudioRoom===room)audioControlCost.record(bytes,performance.now())},onHead:head=>acceptRoomLegacyHead(newRole,head,room,generation,activeSocket),onRenditionHead:head=>{if(newRole==='viewer'&&generation===session&&liveAudioRoom===room)acceptRetainedHead(head,head.profile,room,generation,activeSocket)},onChange:()=>queueMicrotask(()=>{if(liveAudioRoom===room&&generation===session){syncHostRenditionPressure();syncProgrammeLive();renderProgramme()}})});
     liveAudioRoom=room;

     programmePositions.attach({roomId,sourceKey,expiresAtMs:m.expiresAtMs,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,canForward:()=>newRole==='host'||selectedForwarding(),changed:position=>{if(position?.subject.kind==='clip')clips.persistPost(position.subject.id);renderProgramme();queueMicrotask(()=>{if(role)renderEditorEvidence()})},subject:(kind,id)=>{if(kind==='clip'){const card=clips.list().find(c=>c.clipId===id);return card?{signature:card.signature,expiresAtMs:card.expiresAtMs,durationMs:card.durationMs}:undefined}const entry=transcripts.list().find(e=>e.id===id);return entry?{signature:entry.signature,durationMs:entry.endMs-entry.startMs}:undefined}});
    }
    if(newRole==='viewer'&&roomProfile===INDEPENDENT_AUDIO_PROFILE){independentViewer=createIndependentViewer({initialWantsPlay:wantsPlay,element:player,engine:independentEngine!,roomId,sourceKey,signal:controller.signal,isCurrent:()=>generation===session,suppliers,onState:(state,detail)=>{if(generation!==session)return;playbackState=state;$('playback-state').textContent=detail||state;display()},onStats:()=>{if(generation===session)display()},onError:error=>{if(generation===session)failure(error)}});$('viewer-profile').textContent='Sound priority preview. Use the buttons below to play or pause picture and sound together.';}
    else if(newRole==='viewer'&&roomProfile!==CHAT_ROOM_PROFILE)playout=createPlayout({element:player,onState:(state,detail)=>{if(generation!==session)return;playbackState=state;$('playback-state').textContent=detail||state;if(state==='error')message(detail||'Playback failed. Use Rejoin live.',true);display()},onStats:()=>{if(generation===session)display()}});
    // Install the authenticated membership snapshot before asynchronous head
    // verification, so later join/leave events cannot be overwritten by it.
    const welcomePeers=new Map<string,PeerInfo>((m.peers||[]).map((p:PeerInfo)=>[p.id,p]));const welcomeFloor=Number.isSafeInteger(m.revision)&&m.revision>=0?m.revision:0;
    // Revisioned snapshots identify exactly which early deltas they already cover.
    membershipRevisions.clear();
    for(const {message} of staged){
     if(m.participants!==undefined&&(message.type==='peer-joined'||message.type==='peer-left')){
      const joined=message.type==='peer-joined';
      const id=joined?message.peer?.id:message.id;
      const invalid=()=>{membershipBroken=true;archiveNetworkClose()};
      if((joined&&!isRoomPeer(message.peer))||id===m.selfId)throw Error('Invalid room membership update. Rejoin live.');
      const disposition=validateArchiveMembershipDelta(id,message.revision,welcomeFloor,membershipRevisions,Infinity,invalid);
      if(disposition==='invalid')throw Error('Invalid room membership update. Rejoin live.');
      if(disposition==='apply'){
       if(joined)welcomePeers.set(id,message.peer);
       else welcomePeers.delete(id);
      }
      continue;
     }
     if(roomProfile===CHAT_ROOM_PROFILE){
      const result=validateStagedArchiveMembership(message,welcomeFloor,()=>{membershipBroken=true;archiveNetworkClose()});
      if(result==='invalid')throw Error('Ambiguous room membership during startup. Rejoin live.');
      if(result==='ignore')continue;
     }
     if((message.type==='peer-joined'||message.type==='peer-left')&&(!Number.isSafeInteger(message.revision)||message.revision<0)){membershipBroken=true;archiveNetworkClose();throw Error('Invalid membership revision. Rejoin live.')}
     if(Number.isSafeInteger(message.revision)&&message.revision<=welcomeFloor)continue;
     if(message.type==='peer-joined'){const p=message.peer,known=p&&typeof p.id==='string'&&/^[A-Za-z0-9_-]{16}$/.test(p.id)&&welcomePeers.get(p.id);if(!known||known.role!==p.role||known.forwarding!==p.forwarding||known.roomChatVersion!==p.roomChatVersion){membershipBroken=true;archiveNetworkClose();throw Error('Room membership changed during startup. Rejoin live.')}}
     else if(message.type==='peer-left'){if(typeof message.id!=='string'||!/^[A-Za-z0-9_-]{16}$/.test(message.id)||welcomePeers.has(message.id)){membershipBroken=true;archiveNetworkClose();throw Error('Room membership changed during startup. Rejoin live.')}}
    }
    peers=welcomePeers;membershipFloor=welcomeFloor;
    showHostLadderOption();

    if(roomProfile===CHAT_ROOM_PROFILE&&retainedAudio?.status().suspended){
     if(retainedOwner?.roomId!==roomId||retainedOwner?.sourceKey!==sourceKey)throw Error('Retained source room unavailable for reconnect');
     const saved=retainedAudio,room=liveAudioRoom,profile=saved.status().identity?.profile;
     if(!profile||!room)throw Error('Retained source identity unavailable for reconnect');
     if(adaptiveRetainedAudio===saved)await adaptiveRetainedAudio.rebindTransport(retainedTransport(room,generation,activeSocket));
     else await (saved as ReturnType<typeof createRetainedProgrammeAudioBridge>).rebindTransport({roomId,sourceKey,current:()=>generation===session&&ws===activeSocket&&liveAudioRoom===room,
      fetch:(descriptor,signal)=>retainedFetch(room,profile,descriptor,signal),
      history:{requester:selfId,request:room.requestAudioHistory,fetch:room.fetchAudioHistory}});
     if(generation!==session||ws!==activeSocket||signal.aborted)return;
     if(programme.canConsumeLive&&programme.state.owner==='live')void saved.play().catch(()=>{if(generation===session)renderProgramme()});
    }
    if(roomProfile===CHAT_ROOM_PROFILE){
     const offerPageMedia=(kind:'clip'|'audio'|'image'|'photo')=>info.page
      ?(id:string)=>keptPage?.allowsLegacyMedia(info.roomId,kind+':'+id)===true:undefined;
     programmeStills.attach({
      roomId,sourceKey,roomExpiresAtMs:m.expiresAtMs,engine:engine!,privateKey:newRole==='host'?sourcePrivate:undefined,
      current:()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN,
      peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,
      canForward:()=>newRole==='host'||selectedForwarding(),changed:renderClips,
      selected:()=>programmeStillIdFromReference(memberHistorySelected),
      retained:persistProgrammeStill,canOfferPost:offerPageMedia('photo'),
     });
     replays.attach({roomId,sourceKey,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN,peers:()=>[...chatReady].filter(id=>peers.has(id)),isHostPeer:id=>peers.get(id)?.role==='host'&&chatReady.has(id),send:roomMessages.send,card:id=>clips.list().find(c=>c.clipId===id),changed:renderClips});stills.attach({retained:persistSavedStill,canOfferPost:offerPageMedia('image'),cards:()=>clips.list(),roomId,sourceKey,engine:engine!,keepObject:hash=>clips.ownsObject(hash)||audioAssets.ownsObject(hash),privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,canForward:()=>newRole==='host'||selectedForwarding(),changed:renderClips,card:id=>clips.list().find(c=>c.clipId===id)});matchRoom.attach({roomId,sourceKey,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket,peers:()=>[...chatReady].filter(id=>peers.has(id)),isHostPeer:id=>peers.get(id)?.role==='host'&&chatReady.has(id),send:roomMessages.send,changed:renderTimeline});transcripts.attach({roomId,sourceKey,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,changed:renderEditorEvidence});commentary.attach({roomId,sourceKey,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,changed:renderEditorEvidence,transcripts:()=>transcripts.list(),transcriptVersion:transcripts.transcriptVersion});clipCaptions.attach({roomId,sourceKey,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,changed:renderTimeline,card:id=>clips.card(id)});if(newRole==='host'){clipStillController.attach({reservePicture:reserveMomentPicture,current:()=>generation===session&&ws===activeSocket,card:id=>clips.list().find(c=>c.clipId===id),read:clipReader.read,publish:(card,input,signal,current,isExtra)=>stills.publish(card,input,signal,current,isExtra),status:clipStillStatus});aiRequests.attach({url:config.commentary?.url||'/api/commentary',token:info.token,scope:roomId+':'+sourceKey,onPublicLimit:()=>message('The shared daily AI allowance is reached. Video and chat can continue.'),current:()=>generation===session&&ws===activeSocket});clipCaptionController.attach({roomId,sourceKey,privateKey:sourcePrivate!,available:!!config.commentary?.available,current:()=>generation===session&&ws===activeSocket,card:id=>clips.list().find(c=>c.clipId===id),read:clipReader.read,
     // With the Editor on, the sharer's own clip captions are written in its voice; the notebook's names are background for spelling only.
     request:(body,signal,purpose,current,options)=>{const context=config.commentary?.editor===1?commentaryController.captionContext():undefined;return aiRequests.request(context?{...(body as object),context}:body,signal,purpose,current,options)},publish:clipCaptions.publish,publishRecognition:clipCaptions.publishRecognition,publishPassages:clipCaptions.publishPassages,status:clipCaptionStatus});commentaryController.attach({roomId,sourceKey,token:info.token,request:aiRequests.request,config:{available:!!config.commentary?.available,url:config.commentary?.url||'/api/commentary'},current:()=>generation===session&&ws===activeSocket,active:()=>(transcriptEnabled()&&transcriptActive&&!!transcriptSource)||(!!config?.testMode&&fixtureEditor),publish:(result,snapshot,current,profile)=>commentary.publish(result,snapshot,current,profile),transcripts:()=>transcripts.list(),status:commentaryStatus,
     // The live-desk Editor is used only when this deployment's gateway advertises it; otherwise plain commentary continues.
     ...(config.commentary?.editor===1?{editor:{liveText:true,ownWords:true,momentsOnly:momentWriting,heldClip:(judgment,snapshot,current)=>editorClipSource?.checked(judgment,snapshot,current)===true,notableGapMs:()=>highlights.notableGapMs,roundUps:()=>!(config?.commentary?.reports===1&&config?.commentary?.summaries===1),background:()=>config.commentary?.richerFeed===1&&$<HTMLInputElement>('background-opt-in').checked,takes:()=>config.commentary?.richerFeed===1&&$<HTMLInputElement>('takes-opt-in').checked,programme:()=>programmeListing.active(),/* Scripted test posts are written as they arrive; a real desk gathers first (ADR-072). */get gather(){return hostEditorGather(fixtureEditor,dramaProfile())},scoreLine:scoreForEditorPost,listing:()=>programmeListing.editorReference(),story:()=>editorStory(commentary.list().filter(entry=>!priorListingPosts.has(entry.id)&&!isReportPlaceholder(entry)&&reportingCommentary(entry)),commentary.proofState),brief:()=>editorBrief(!programmeListing.active()&&moments.active?$<HTMLInputElement>('moments-source-note').value:''),profile:programmeListing.profile,revise:(id,post,snapshot,current)=>commentary.revise(id,post,snapshot,current)}}:{})});
     if(config.commentary?.editor===1&&config.commentary?.reports===1){
      const live=()=>generation===session&&ws===activeSocket;
      reportRequests.attach({url:config.commentary?.url||'/api/commentary',token:info.token,scope:roomId+':'+sourceKey,current:live});
      reportDesk.attach({roomId,sourceKey,current:live,active:()=>(transcriptEnabled()&&transcriptActive&&!!transcriptSource)||(!!config?.testMode&&fixtureEditor),transcripts:()=>transcripts.list(),transcriptVersion:transcripts.transcriptVersion,
       request:(body,signal,current)=>reportRequests.request(body,signal,'report',current),
       hold:(post,snapshot,current)=>commentary.hold(post,snapshot,current),fill:(id,post,snapshot,current)=>commentary.fillReport(id,post,snapshot,current),abandon:id=>commentary.remove(id),
       orphans:()=>commentary.list().filter(isReportPlaceholder).map(entry=>entry.id),
       timing:()=>!momentWriting()?'paced':config?.commentary?.summaries===1?'breaks':'never',summaries:()=>config?.commentary?.summaries===1,
       football:footballEventProfile,
       publishedSummaries:()=>commentary.list().flatMap(entry=>{
        if(entry.kind!=='recap'||entry.withdrawn||priorListingPosts.has(entry.id)||isReportPlaceholder(entry)||!commentaryPublishable(entry,commentary.proofState(entry),true))return [];
        const excerpts=entry.evidence.map(e=>e.transcript).sort((a,b)=>a.startMs-b.startMs);
        const kinds:BreakCue[]=[];
        excerpts.forEach((excerpt,index)=>{const cue=breakCueIn(excerpt,excerpts[index-1],footballEventProfile());if(cue)kinds.push(cue.kind)});
        return kinds;
       }),
       background:summary=>{
        const listing=programmeListing.active();
        const standing=commentary.list().filter(entry=>!entry.withdrawn&&!isReportPlaceholder(entry)&&entry.kind!=='explainer'&&commentaryPublishable(entry,commentary.proofState(entry),true));
        const story=summaryStory(standing.filter(entry=>!summary||!priorListingPosts.has(entry.id)),summary);
        return {title:listing?.title||(isPlaceholderName(reportRoomName)?undefined:reportRoomName),profile:programmeListing.profile(),names:listing?[...listing.teams,...listing.people]:[],story};
       },
       answers:()=>roomQuestions.answers(feed.entries),
       // The room asks in chat, under its own name; people answer there (ADR-114).
       ask:question=>{
        if(role!=='host'||!live())return;
        if(feed.send(ROOM_VOICE,question,[...chatReady].filter(id=>peers.has(id)),'host',undefined,selfId,'question')){
         const entry=feed.entries.at(-1);
         if(entry?.text===question)roomQuestions.asked(entry);
        }
       },
       status:text=>{const e=document.getElementById('report-status');if(e)e.textContent=text},pacing:{summaryAfterMs:highlights.summaryAfterMs,...(config.testMode?(window as any).__sameEndReportPacing:undefined)}});
     }}audioAssets.attach({selfId,retained:persistSavedAudio,canOfferPost:offerPageMedia('audio'),roomId,sourceKey,engine:engine!,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,canForward:()=>newRole==='host'||selectedForwarding(),changed:renderClips,card:id=>clips.card(id),keepObject:hash=>clips.ownsObject(hash)||stills.ownsObject(hash)});if(newRole==='host')audioController.attach({current:()=>generation===session&&ws===activeSocket,card:id=>clips.list().find(c=>c.clipId===id),read:clipReader.read,publish:(card,input,signal,current)=>audioAssets.publish(card,input,signal,current),status:clipAudioSourceStatus});exportPermissions.attach({roomId,sourceKey,privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,authority:(id,key)=>key===sourceKey&&peers.get(id)?.role==='host'&&chatReady.has(id),resolvePublished:b=>matchesPublishedPhoto(b,programmeStills.object)||selectedRepresentations.resolvePublished(b),consent:()=>newRole==='host'&&roomSharingAllowed()&&$<HTMLInputElement>('clip-export-opt-in').checked,changed:revoked=>{selectedMediaShare?.authorityChanged(revoked)}});clips.attach({selfId,holderObserved:observeHolder,canOfferPost:offerPageMedia('clip'),roomId,sourceKey,maxExpiresAtMs:m.expiresAtMs,engine:engine!,proofs:id=>({stills:stills.list().filter(item=>item.clipId===id),audio:audioAssets.get(id),caption:clipCaptions.list().find(item=>item.clipId===id),recognition:clipCaptions.recognitions().find(item=>item.clipId===id),passages:clipCaptions.passages().find(item=>item.primary.clipId===id),position:programmePositions.get('clip',id)}),restoreProofs:record=>{if(record.position)programmePositions.restore(record.position);for(const still of record.stills)stills.restore(still);if(record.audio)audioAssets.restore(record.audio);if(record.caption)clipCaptions.restore(record.caption);if(record.recognition)clipCaptions.restoreRecognition(record.recognition);if(record.passages)clipCaptions.restorePassages(record.passages)},preferredClipIds:newRole==='host'?preferredHostClips:undefined,protectedClipIds:()=>viewer.selection?[viewer.selection.clipId]:[],protectedMetadataClipIds:()=>audioPlayer.selection?[audioPlayer.selection.clipId]:[],keepObject:hash=>(stills.ownsObject?.(hash)??false)||audioAssets.ownsObject(hash),privateKey:newRole==='host'?sourcePrivate:undefined,current:()=>generation===session&&ws===activeSocket,peers:()=>[...chatReady].filter(id=>peers.has(id)),send:roomMessages.send,canForward:()=>newRole==='host'||selectedForwarding(),changed:renderClips,storageStatus:(text:string)=>{if(generation===session)storageController.external(text)}});await clips.restore();if(generation!==session||signal.aborted)return;attachRenditionPreparation(()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN);setAutomaticPictures($<HTMLInputElement>('clip-pictures-auto').checked);viewer.reattach();audioPlayer.reattach();if(readingVideoFocus&&videoFocus.current)applyVideoFocus(videoFocus.current);if(newRole==='host')enableHostEnrichment();}
    headFlushing=true;if(m.head)enqueueHead(m.head);
    for(const {message} of staged){
     if(message.type==='head')enqueueHead(message.head);
     else if(message.type==='signal')queueAuthenticatedSignal(message.from,message.data);
    }
    staged.length=0;stagedBytes=0;
    while(headQueue.length){const next=headQueue.shift()!;headBytes-=next.size;await acceptHead(next.head);if(generation!==session||joinFailed)return;}
    headFlushing=false;if(generation!==session||joinFailed)return;
    // Awaited setup may outlast the original authority or the candidate's lease.
    requireCurrentPreparedRoom(m.expiresAtMs);
    // Only verified, supported startup heads may activate transports or fetch.
    peersEnabled=true;renderFeed();for(const p of peers.values())void linkPeer(p).catch(error=>{if(generation===session)failure(error)});
    manifestDiscovery=undefined;
    if(config.holderLookup===1&&roomProfile===CHAT_ROOM_PROFILE&&!(config.testMode&&(window as any).__sameEndDisableHolderLookup)){
     const current=()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN&&Date.now()<m.expiresAtMs;
     manifestDiscovery=createManifestDiscovery({current,deferUntilReady:clipStartupModeForRoom!=='baseline',canForward:()=>newRole==='host'||selectedForwarding(),ready:peer=>peers.has(peer)&&chatReady.has(peer),
      entries:()=>clips.directoryEntries(),
      control:frame=>{if(current()&&activeSocket.bufferedAmount<65536)activeSocket.send(JSON.stringify(frame))},
      direct:(peer,raw)=>current()&&!!activeEngine()?.sendChat(peer,raw),
      confirm:(peer,id,hash)=>{if(clipAssetOwner(id))clips.confirmHolder(peer,id,hash)}
     });
    }
    earlyDescription?.ready();
    if(newRole==='host'&&earlyDescription){const relay=earlyDescription;putEarlyDescription=card=>relay.put(card);const latest=clips.list().filter(card=>card.sourceKey===sourceKey).sort((a,b)=>b.issuedAtMs-a.issuedAtMs)[0];if(latest)relay.put(latest)}
    if(newRole==='host'&&roomProfile===CHAT_ROOM_PROFILE){chatRoomExpiresAt=m.expiresAtMs;chatRoomDeadlineMono=Math.min(info.expectedDeadlineMono??Infinity,performance.now()+Math.max(0,m.expiresAtMs-Date.now()));}
    applyRoomAccess(m.roomAccess,newRole==='host');
    // Coming in on the sharer's invitation makes this browser their follower. Any other way in, the coordinator says no.
    if(newRole==='viewer'&&!info.page?.deviceId&&joinViewerKey&&config.approvalEntry===1)void invitedFollow.entered({roomId:info.roomId,invitation:info.token,sessionKey:joinViewerKey}).catch(()=>{});
    joined=true;
    if(info.page&&roomProfile===CHAT_ROOM_PROFILE){deviceSocket=activeSocket;roomDevices?.checkNow();}
    if(newRole==='host'&&info.newListing)resetUndertakings();showHostedTranscriptionChoice();if(newRole==='host'&&config.roomSharing===1)hostSharing.connect(info.roomId,activeSocket);if(newRole==='host')void hostRoomAccess.connect({roomId:info.roomId,hostToken:info.token},info.newListing?.listed,info.pageTitle,info.newListing?.askFirst,info.newListing?.cover,info.newListing?.undertaking);joinedRoom=roomProfile===CHAT_ROOM_PROFILE?{roomId,sourceKey}:undefined;if(joinedRoom){socialPlaybackAuthority.begin(roomId,sourceKey,m.expiresAtMs);viewingRoomUntil=m.expiresAtMs;beginDurableViewing(m.expiresAtMs,info.renewingPage===true)}
    if(joinedRoom){
     const updatedPositions=new Map<string,RoomTextCopy>();
     function updateWritingPosition(signature:string,time:number,peer:string){
      const entry=retainedWriting().find(item=>item.signature===signature);
      if(!entry||!recordHistoryPosition(entry,time,peers.get(peer)?.role==='host'))return;
      const first=updatedPositions.size===0;
      updatedPositions.set(signature,{entry,receivedAt:roomTextReceipts.get(entry),positionAt:writingPosition(entry)});
      if(first)queueMicrotask(()=>{
       const changes=[...updatedPositions.values()];updatedPositions.clear();
       if(generation!==session||ws!==activeSocket||signal.aborted)return;
       renderTimeline();
       const store=clips.viewingStore();
       if(store&&storagePreference.desired&&localSocialPlaybackCurrent())
        void store.saveRoomText(changes,viewingRoomUntil).catch(()=>{});
      });
     }
     writingHistory=createRoomWritingHistory({
      current:peer=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN&&Date.now()<m.expiresAtMs&&chatReady.has(peer),
      host:peer=>peers.get(peer)?.role==='host',
      canRead:()=>(newRole==='viewer'||info.restoreOwner===true)&&(config.memberHistory!==1||memberHistory?.isReady()===true),
      canServe:()=>newRole==='host'||selectedForwarding(),
      records:()=>[
       ...retainedWriting().map(entry=>({entry,position:writingPosition(entry)})),
       ...(memberHistory?.writingRecords().map(entry=>({entry,position:entry.issuedAtMs}))??[]),
      ],send:roomMessages.send,
      position:updateWritingPosition,accept:acceptHistoricalWriting
     });
     for(const peer of chatReady)writingHistory.ready(peer);
    }
    if(info.restoreOwner&&joinedRoom){
     await restoreReturningOwnerText(joinedRoom,m.expiresAtMs);
     if(generation!==session||signal.aborted)return;
    }
    if(joinedRoom&&config.memberHistory===1){
     memberHistory?.close();const h=createMemberHistory({roomId,selfId,role:newRole,expiresAtMs:m.expiresAtMs,current:()=>generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN&&localSocialPlaybackCurrent(),send:(id,raw)=>roomMessages.send(id,raw),peers:()=>[...chatReady].filter(id=>peers.has(id)),selected:()=>memberHistorySelected,canRelay:()=>newRole==='host'||selectedForwarding(),deliver:entry=>feed.acceptVerified(entry),persistPin:ref=>{const store=clips.viewingStore(),until=viewingRoomUntil;if(store&&until&&storagePreference.desired)void store.pinSignedMember(ref,until).catch(()=>{if(memberHistory===h)storageController.external('Could not save a selected post on this device.',true)})},persist:raw=>{const store=clips.viewingStore(),until=viewingRoomUntil;if(store&&until&&storagePreference.desired)void store.saveSignedMember(raw,until).catch(()=>{if(memberHistory===h)storageController.external('Could not save some signed member posts on this device.',true)})},sync:()=>{if(generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN)activeSocket.send(JSON.stringify({type:'member-bindings-sync'}))}});memberHistory=h;feed.setSigner(entry=>h.create(entry),raw=>{h.remember(raw)},true);activeSocket.send(JSON.stringify({type:'member-bind',key:h.key}));
     // A lost binding snapshot can be recovered through bounded, rate-limited syncs.
     let bindingRetries=0,bindingTimer:ReturnType<typeof setTimeout>|undefined;
     const retryBinding=()=>{if(bindingRetries>=3||memberHistory!==h||generation!==session||ws!==activeSocket||activeSocket.readyState!==WebSocket.OPEN||h.isReady())return;bindingRetries++;activeSocket.send(JSON.stringify({type:'member-bindings-sync'}));bindingTimer=setTimeout(retryBinding,1200)};
     bindingTimer=setTimeout(retryBinding,1200);sessionSignal.addEventListener('abort',()=>{if(bindingTimer!==undefined)clearTimeout(bindingTimer)},{once:true});
    }
    const savedTitle=applyRoomTitle(m.roomTitle);
    const fallbackTitle=info.pageTitle&&!isPlaceholderName(info.pageTitle)?info.pageTitle:'';
    if(!savedTitle&&fallbackTitle)setUnifiedRoomName(fallbackTitle);
    if(info.page)setPageConnection(info.page);
    if(newRole==='host'&&info.page?.privateKey){
     showOwnRoomName(savedTitle??info.pageTitle??'',info.page);
     if(savedTitle)renameOwnRoom(savedTitle);
     else if(fallbackTitle&&!info.newListing)void hostRoomAccess.seedTitle(info.roomId,fallbackTitle);
    }else if(!info.renewingPage)showOwnRoomName('');
    showSession();if(joinedRoom)activateRoomStorage(()=>generation===session&&ws===activeSocket&&!signal.aborted&&activeSocket.readyState===WebSocket.OPEN);if(roomProfile===CHAT_ROOM_PROFILE){disposeKeepalive=startChatKeepalive({current:()=>generation===session&&ws===activeSocket&&!signal.aborted&&activeSocket.readyState===WebSocket.OPEN,send:()=>activeSocket.send(JSON.stringify(config.membershipPages===1?{type:'ping',membershipSync:1}:{type:'ping'})),onError:error=>{if(generation===session&&ws===activeSocket){failure(error);activeSocket.close()}}});sessionSignal.addEventListener('abort',disposeKeepalive,{once:true});}if(!prepared)resolve();return;
   }
   if(m.type==='membership-refresh'||m.type==='membership-refresh-page'){
    if(!joined||config.membershipPages!==1||!Number.isSafeInteger(m.revision)||m.revision<0||
       sizeOf(m)>MAX_CONTROL_BYTES)throw Error('Invalid room membership refresh.');
    const revision=m.revision;
    if(revision<membershipFloor||(rosterRefresh&&revision<rosterRefresh.revision))return;
    let roster:PeerInfo[]|undefined;
    if(m.type==='membership-refresh'){
     if(m.selfId!==selfId||m.participants===undefined)throw Error('Invalid room membership refresh.');
     const reader=createRoomMembershipReader(m);
     if(newRole==='viewer')applyRoomTitle(m.roomTitle);
     applyRoomAccess(m.roomAccess,newRole==='host');
     rosterRefresh={revision,reader};
     roster=reader.result();
    }else{
     if(!rosterRefresh||rosterRefresh.revision!==revision)return;
     roster=rosterRefresh.reader.receive(m);
    }
    if(!roster)return;
    rosterRefresh=undefined;
    const current=new Map(roster.map(peer=>[peer.id,peer]));
    const superseded=(id:string)=>(membershipRevisions.get(id)??-1)>revision;
    membershipFloor=revision;
    for(const [id,seen] of membershipRevisions)if(seen<=revision)membershipRevisions.delete(id);
    for(const id of peers.keys())if(!current.has(id)&&!superseded(id))removeRoomPeer(id);
    const connecting=[];
    for(const peer of roster){
     if(superseded(peer.id))continue;
     const known=peers.get(peer.id);
     if(known&&known.role===peer.role&&known.forwarding===peer.forwarding&&known.roomChatVersion===peer.roomChatVersion)continue;
     if(known)removeRoomPeer(peer.id);
     connecting.push(addRoomPeer(peer));
    }
    await Promise.all(connecting);
    return;
   }
   if(m.type==='ice-config'){if(!iceConfig?.receive(m))throw Error('Invalid room ICE configuration');return;}
   if(earlyDescription?.receive(m))return;
   if((m.type==='member-bindings'||m.type==='member-bindings-page')&&memberHistory){
    const h=memberHistory,wasReady=h.isReady();
    if(h.snapshot(m)){
     if(!wasReady&&h.isReady())for(const peer of chatReady)writingHistory?.ready(peer);
     renderFeed();
     const store=clips.viewingStore(),until=viewingRoomUntil,epoch=memberStorageEpoch;
     if(store&&until&&storagePreference.desired){
      const before=h.writingRecords();
      const current=()=>memberHistory===h&&clips.viewingStore()===store&&viewingRoomUntil===until&&memberStorageEpoch===epoch&&
       storagePreference.desired&&localSocialPlaybackCurrent()&&generation===session&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN;
      void restoreSignedMemberSnapshot({current,readPosts:()=>store.signedMembers(until),readPins:()=>store.signedMemberPins(until),
       restore:raw=>h.restore(raw),pin:ref=>{h.pin(ref,false,false)},notify:guard=>{
        h.notifyRestored(guard);
        if(guard()&&h.isReady()&&h.writingRecords()!==before)for(const peer of chatReady)writingHistory?.available(peer);
       }}).catch(()=>{});
     }
    }
    return;
   }

   if(m.type==='peer-joined'||m.type==='peer-left'){
    const joined=m.type==='peer-joined';
    const id=joined?m.peer?.id:m.id;
    const invalidate=()=>{membershipBroken=true;archiveNetworkClose()};
    if(id===selfId||(joined&&!isRoomPeer(m.peer))){invalidate();throw new MembershipOverflowError()}
    const disposition=validateArchiveMembershipDelta(id,m.revision,membershipFloor,membershipRevisions,
      config.membershipPages===1?Infinity:256,invalidate);
    if(disposition==='invalid')throw new MembershipOverflowError();
    if(disposition==='ignore')return;
   }
   if(m.type==='peer-joined'){await addRoomPeer(m.peer);return}
   if(m.type==='peer-left'){removeRoomPeer(m.id);return}
   if(m.type==='signal'){
    // Cloud control invocations may deliver authenticated signal before peer-joined.
    // Wait for its room membership hint rather than creating an unbound peer.
    if(!peersEnabled||!peers.has(m.from)){queueAuthenticatedSignal(m.from,m.data);return}
    const member=peers.get(m.from),transport=activeEngine();try{await transport?.handleSignal(m.from,m.data);}catch(error){if(generation===session&&activeEngine()===transport&&peers.get(m.from)===member)throw error;}return;
   }
   if(m.type==='holder-result'){manifestDiscovery?.result(m.hash,m.peers);return}
   if(m.type==='head'){if(roomProfile===CHAT_ROOM_PROFILE){activeSocket.close();throw Error('Unexpected media in chat room.');}if(headFlushing)enqueueHead(m.head);else await acceptHead(m.head);}
  })().catch(error=>{if(generation!==session||ws!==activeSocket)return;if(adoptingPreparedRoom){joinFailed=true;reject(error);return}if(error instanceof MembershipOverflowError&&joined){membershipBroken=true;archiveNetworkClose();peersEnabled=false;activeEngine()?.close();peers.clear();peerStates.clear();display();if(newRole==='viewer'&&config.viewerResume)scheduleRecovery();else message('Room membership changed too often. Use Rejoin live.',true);return}if(!joined)joinFailed=true;if(error instanceof ViewingUnavailableError && joined){void leave().catch(()=>{}).then(()=>{if(session===generation+1)failure(error)});}else if(joined)failure(error);reject(error)})};
  if(prepared){
    opened=true;
    void prepared.welcome.adopt(receive).then(()=>{
      adoptingPreparedRoom=false;
      if(joined&&!joinFailed&&!membershipBroken&&generation===session&&!signal.aborted&&ws===activeSocket&&activeSocket.readyState===WebSocket.OPEN)resolve();
      else reject(Error('Room recovery failed.'));
    },reject);
  }else activeSocket.onmessage=event=>{void receive(event)};
 }), 'Room join').finally(()=>signal.removeEventListener('abort',abortJoin));}catch(error){
  disposeIce();disposeKeepalive();disposeOutgoing();const reason=signal.aborted?abortReason(signal):error;
  if(reason instanceof RoomTicketError&&preserved&&generation===session&&!leaving)if(reason.code!=='room-full')retireDeniedRecovery(reason.status,info.roomId);
  if(socket){socket.onopen=null;socket.onmessage=null;socket.onclose=null;socket.onerror=null;socket.close()}
  if(reason instanceof TicketUpgradeError&&newRole==='viewer'&&!retry?.attempted&&!signal.aborted&&generation===session&&!leaving){
   // The next ticket can fail before it owns a socket. Detach this failed
   // attempt so that the replacement can still clear its provisional role.
   if(ws===socket)ws=undefined;
   return connectRoom(info,newRole,forwarding,signal,{attempted:true,viewerKey:joinViewerKey},preserved);
  }
  if(generation===session&&!leaving&&ws===socket){
   const sameOwnedRoom=!signal.aborted&&newRole==='viewer'&&!!preserved&&
    preserved.roomId===info.roomId&&preserved.sourceKey===info.sourceKey&&
    roomId===preserved.roomId&&sourceKey===preserved.sourceKey&&
    retainedOwner===preserved.owner&&retainedAudio===preserved.bridge&&
    (!preserved.bridge||!!preserved.owner?.active);
   const keepStory=!!storyOwner&&moments.active;
   const keepIdleHost=newRole==='host'&&(info.expectedDeadlineMono!==undefined||
     (!!idleHostOwner&&!signal.aborted&&idleHostOwner.roomId===info.roomId&&idleHostOwner.sourceKey===info.sourceKey));
   await leave(!!info.renewingPage||sameOwnedRoom||keepStory||keepIdleHost,false,keepStory);
  }
  throw reason;
 }
}
function suppliers(){if(!peersEnabled)return [];return [...peers.values()].sort((a,b)=>(a.role==='host'?1:0)-(b.role==='host'?1:0)||a.id.localeCompare(b.id)).filter(p=>p.role==='host'||p.forwarding).map(p=>p.id)}
async function acceptHead(head:LiveHead){
 if(independentViewer){await independentViewer.acceptHead(head);return}
 const generation=session;if(role!=='viewer')return;
 await verifyHead(head,roomId,sourceKey);if(generation!==session)return;
 if(head.sequence<=acceptedSequence)return;
 if(acceptedEpoch&&head.epochId!==acceptedEpoch)throw Error('The source session changed. Rejoin with a new invitation.');
 const init=head.objects.find(o=>o.kind==='init');if(init)selectMediaSource(init.mime);
 const newest=Math.max(-1,...head.objects.filter(o=>o.kind==='media').map(o=>o.sequence));
 if(newest!==demandSequence){demandSequence=newest;demandChangedAt=performance.now()}
 acceptedSequence=head.sequence;acceptedEpoch=head.epochId;latestHead=head;
 if(init)$('viewer-profile').textContent=profileNotice(declaredSoundProfile(init.mime),false);
 trace('head-accept',{head:head.sequence,seq:Math.max(0,...head.objects.filter(o=>o.kind==='media').map(o=>o.sequence))});
 void processMedia().catch(error=>{if(generation===session)failure(error)});
}
async function maybePlay(userRequested=false){
 if(independentViewer){if(wantsPlay&&userRequested)await independentViewer.play();return}
 if(!wantsPlay||!playout||playing||!player.paused||Number(playout.stats().bufferedSeconds)<1)return;
 const generation=session;playing=true;try{await limit(playout.play(),'Playback start',8000)}catch(error){if(generation===session)message('Press Enable sound and play to start playback. '+(error instanceof Error?error.message:''),true)}finally{if(generation===session)playing=false}
}
async function processMedia(){
 if(processing||role!=='viewer'||!latestHead||!engine||!playout)return;
 processing=true;const generation=session;
 try{
  while(generation===session&&latestHead&&engine&&playout){
   if(latestHead.expiresAtMs<Date.now())throw Error('Live source metadata expired. Waiting for a fresh source.');
   const head=latestHead,init=head.objects.find(o=>o.kind==='init'),media=head.objects.filter(o=>o.kind==='media').sort((a,b)=>a.sequence-b.sequence);
   if(!init||!media.length)return;
   let descriptor:ObjectDescriptor|undefined;
   if(!initAppended)descriptor=init;
   else {if(nextSequence===undefined)nextSequence=media[Math.max(0,media.length-3)].sequence;descriptor=media.find(o=>o.sequence===nextSequence);if(!descriptor){if(nextSequence<media[0].sequence)throw Error('The retained video has moved past your position. Use Rejoin live.');if(head.ended){playout.end();$('playback-state').textContent='The source stopped; finishing the remaining buffer.'}return}}
   const available=suppliers();if(!available.length)return;
   let bytes:Uint8Array|undefined,last:unknown;
   for(let attempt=0;attempt<3&&generation===session;attempt++){try{bytes=await engine.fetch(descriptor,available,controller.signal);break}catch(error){last=error;if(controller.signal.aborted)throw error;await wait(500)}}
   if(!bytes)throw last||Error('No peer currently has the required video. Rejoin live if the source is running.');
   if(generation!==session)return;
   await playout.append(descriptor,bytes);receivedObjects++;
   if(descriptor.kind==='init')initAppended=true;else nextSequence=descriptor.sequence+1;
   await maybePlay();display();
  }
 }finally{if(generation===session)processing=false}
}
async function publishHead(ended=false,generation=session,signal?:AbortSignal){
 if(generation!==session||role!=='host'||!sourcePrivate)return;
 if(!ended&&signal?.aborted)throw abortReason(signal);
 const work=headChain.catch(()=>{}).then(async()=>{
  if(generation!==session||!sourcePrivate)return;
  if(!ended&&signal?.aborted)throw abortReason(signal);
  const now=Date.now();const head=await signHead({version:'semk2-pilot/1',roomId,epochId:sourceEpoch,sequence:headSequence++,issuedAtMs:now,expiresAtMs:now+45000,ended,objects:[...sourceObjects]},sourcePrivate);
  if(generation===session){if(!ended&&signal?.aborted)throw abortReason(signal);trace('head-send',{head:head.sequence,seq:Math.max(0,...head.objects.filter(o=>o.kind==='media').map(o=>o.sequence))});send({type:'head',head});}
 });
 headChain=work.catch(()=>{});await work;
}
async function publishObject(object:MediaInput,generation:number,signal:AbortSignal){
 if(generation!==session||signal.aborted)throw abortReason(signal);
 if(!engine)throw Error('The peer engine is unavailable');
 const descriptor=await engine.put(object);if(generation!==session||signal.aborted)throw abortReason(signal);
 sourceObjects.push(descriptor);
 const newest=descriptor.mediaStartMs;sourceObjects=sourceObjects.filter(o=>o.kind==='init'||newest-o.mediaStartMs<100000).slice(-128);
 await publishHead(false,generation,signal);
}
async function beginPublishing(stream:MediaStream,ownedStream:MediaStream=stream,releaseCapture=ownCaptureTracks(ownedStream),profile?:typeof INDEPENDENT_AUDIO_PROFILE,picture:PicturePreset=picturePreset(undefined)){
 const listing=newListing('entry');
 stream=selectCaptureTracks(stream);
 const generation=session;
 let productionError:unknown;
 const reportProductionError=(error:unknown)=>{productionError??=error;if(generation===session)failure(productionError)};
 const lifetime=createCaptureLifetime(stream,controller.signal);captureLifetime=lifetime;
 const current=()=>{if(generation!==session)throw new DOMException('Share cancelled','AbortError');lifetime.assertLive()};
 try{
 current();
 if(profile&&!stream.getAudioTracks().length)throw Error('Sound priority needs shared sound. Select tab sound, or turn off the preview to share picture only.');
 $('host-profile').textContent=profile? 'Sound priority preview. Keep the host computer awake while the group watches.':profileNotice(stream.getAudioTracks().length?'sound-track':'soundless',true);
 captureCleanup=()=>{sharedTabSound.detach('cast',ownedStream);releaseCapture()};sharedTabSound.attach('cast',ownedStream);preview.srcObject=new MediaStream(stream.getTracks());
 const identity=await lifetime.wait(createSourceIdentity(),'Source identity creation');current();sourcePrivate=identity.privateKey;sourceKey=identity.publicKey;sourceEpoch=randomKey();
 const hostAccess=privateHostAccess();
 const {response,data:created}=await roomRequest('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json',...(hostAccess?{'X-Create-Key':hostAccess}:{})},body:JSON.stringify({sourceKey,...(profile?{profile}:{})})},lifetime.signal);
 current();if(!response.ok)throw Error(created.error||'Cannot create a room. Open your hosting link.');
 await connectRoom({roomId:created.roomId,token:created.hostToken,sourceKey,profile,newListing:listing},'host',true,lifetime.signal);current();
 const source=profile?createIndependentSource({engine:independentEngine!,roomId,sourceKey,privateKey:sourcePrivate!,epochId:sourceEpoch,roomExpiresAtMs:created.expiresAtMs,iceServers:roomIceServers,signal:controller.signal,isCurrent:()=>generation===session,sendHead:head=>send({type:'head',head}),onError:error=>{if(generation===session){reportProductionError(error);if(publisher)void stopPublishing().catch(reportProductionError)}}}):undefined;
 independentSource=source;
 const started=await startPublisher(stream,{signal:lifetime.signal,onObject:source?source.onMuxedObject:object=>publishObject(object,generation,lifetime.signal),...(source?{experimentalAudio:source.audio,onMuxedTimingObject:source.onMuxedTimingObject,onMuxedTerminalAudioOnly:source.onMuxedTerminalAudioOnly,onMuxedTimingError:source.onMuxedTimingError}:{}),onState:(state,detail)=>{if(generation!==session)return;publisherState=state;$('publisher-state').textContent=detail||state;if(state==='error'){reportProductionError(Error(detail||'The source stopped producing video'));void stopPublishing().catch(reportProductionError)}else if(state==='capture-ended'){message(detail||'Screen sharing ended.');if(publisher)void stopPublishing().catch(error=>{if(generation===session)failure(error)})}display()},...picture,fragmentSeconds:2});
 try{current()}catch(error){await started.stop().catch(()=>{});throw error}publisher=started;
 if(source){await lifetime.wait(limit(source.ready,'Sound priority startup'),'Sound priority startup');current()}
 const invite=new URL(location.origin+'/');invite.hash=new URLSearchParams({room:created.roomId,join:created.viewerToken,source:sourceKey,...(profile?{mode:profile}:{})}).toString();offerHostInvitation(invite.href,true);
 publishTimer=setInterval(()=>{if(generation===session)void(source?source.heartbeat():publishHead(false,generation,lifetime.signal)).catch(error=>{if(generation===session&&!lifetime.signal.aborted)failure(error)})},10000);
 return {inviteUrl:lastInvitation};
 }catch(error){lifetime.dispose();if(captureLifetime===lifetime)captureLifetime=undefined;releaseCapture();if(generation===session)await leave();throw productionError??error}
}

let pageRenewal:AbortController|undefined;
function startLastingPageRenewal(page:PageConnection){
 if(pageRenewal||currentPageConnection()!==page||hostLeavePending||pendingRoomEntry)return;
 const renewal=new AbortController();pageRenewal=renewal;
 const current=()=>currentPageConnection()===page&&!hostLeavePending&&!pendingRoomEntry&&!renewal.signal.aborted;
 const owner=!!page.privateKey,forwarding=owner||selectedForwarding(),invitation=lastInvitation;
 const oldExpiry=viewingRoomUntil;
 storyConnection.stop();idleHostConnection.stop();cancelRecovery();activeEngine()?.close();
 streamStatus('Reconnecting to this page…');
 const renew=async()=>{
  const options={controlOrigin,signal:renewal.signal};
  const fresh=owner?await openOwnerPage(page.roomId,{...options,createKey:privateHostAccess()}):
    await openInvitedPage(page.roomId,page.sourceKey,page.viewerToken,options,config.approvalEntry===1?viewerSessionKey:undefined);
  if(!current())return;
  if(fresh.epoch.expiresAtMs<=Math.max(oldExpiry,Date.now()))throw Error('Waiting for the next room connection.');
  if(fresh.connection.deviceId!==page.deviceId)throw Error('Pairing ended.');
  const keepCapture=owner&&!!storyOwner&&moments.active;
  const expected=session+1;
  await leave(true,false,keepCapture);
  if(!current()||session!==expected)return;
  if(owner){sourcePrivate=page.privateKey;sourceKey=page.sourceKey}
  const info:RoomConnectionInfo={renewingPage:true,roomId:page.roomId,sourceKey:page.sourceKey,
   token:fresh.connection.hostToken??fresh.connection.viewerToken,profile:CHAT_ROOM_PROFILE,
   expectedExpiresAt:fresh.epoch.expiresAtMs,restoreOwner:owner,page:fresh.connection};
  await connectRoom(info,owner?'host':'viewer',forwarding,controller.signal);
  if(currentPageConnection()!==fresh.connection||session!==expected||hostLeavePending)return;
  idleHostOwner=undefined;
  if(owner&&keepCapture&&storyOwner&&moments.active){
   storyOwner={...storyOwner,token:info.token,expiresAt:chatRoomExpiresAt,deadlineMono:chatRoomDeadlineMono};
   storyConnection.start(chatRoomExpiresAt,chatRoomDeadlineMono);
   await retryStoryRecording();
  }
  if(owner)offerHostInvitation(invitation,false);
  else lastInvitation=invitation;
  roomShell.hostRecovery(null);streamStatus('');
 };
 void retryPageRenewal(renew,current,renewal.signal,()=>streamStatus('Waiting for the page connection. Retrying automatically…'))
  .catch(async error=>{if(!current())return;await leave(false,false);failure(error)})
  .finally(()=>{if(pageRenewal===renewal)pageRenewal=undefined});
}
async function enterOwnerPage(id:string,listing?:NewListing){
 checkRoomCapabilities();
 if(config.persistentPages!==1)throw Error('This coordinator cannot open lasting pages.');
 const expected=session+1;await leave(false,true);
 if(session!==expected)throw new DOMException('Page entry cancelled','AbortError');
 const signal=controller.signal;
 try{
  const {connection,epoch,name}=await openOwnerPage(id,{controlOrigin,createKey:privateHostAccess(),signal});
  if(signal.aborted||session!==expected)throw new DOMException('Page entry cancelled','AbortError');
  sourcePrivate=connection.privateKey;sourceKey=connection.sourceKey;viewerSessionKey='';
  await connectRoom({roomId:id,sourceKey,token:epoch.hostToken,profile:CHAT_ROOM_PROFILE,
    expectedExpiresAt:epoch.expiresAtMs,restoreOwner:true,page:connection,newListing:listing,pageTitle:name},'host',true,signal);
  if(signal.aborted||session!==expected)throw new DOMException('Page entry cancelled','AbortError');
  offerHostInvitation(privatePageLink(location.origin,id,sourceKey,epoch.viewerToken),!!listing);hideOwnerReturn();
  if(keeperShell())await rememberKeeperAttachment({role:'owner',roomId:id});
  streamStatus('');
  return lastInvitation;
 }catch(error){if(session===expected)await leave();throw error;}
}
// Older test-mode fixtures omit the input. Production creation requires the name from the chosen surface.
function requireRoomName(field:'entry-room-name'|'page-name'){
 const input=$<HTMLInputElement>(field);
 const error=$(field==='page-name'?'page-create-error':'home-create-error');
 const checked=checkRoomName(input?.value.trim()||(config?.testMode?'Test room':''));
 if('problem' in checked){
  error.textContent=checked.problem;error.classList.remove('hidden');
  input?.setAttribute('aria-invalid','true');input?.focus();
  return;
 }
 error.textContent='';error.classList.add('hidden');
 input?.removeAttribute?.('aria-invalid');
 return checked.name;
}
async function startChatRoom(name:string,listing:NewListing){
 checkRoomCapabilities();
 if(config.roomChatVersion!==1||config.chatRoomProfile!==CHAT_ROOM_PROFILE)throw Error('Watch rooms are not supported by this service.');
 if(config.persistentPages===1){
  const generation=session;
  const id=await createPageOwner(name);
  if(session!==generation||hostLeavePending)throw new DOMException('Room cancelled','AbortError');
  const inviteUrl=await enterOwnerPage(id,listing);
  $<HTMLInputElement>('clip-pictures-auto').checked=true;setAutomaticPictures(true);
  if($<HTMLInputElement>('stream-video-auto').checked)startStreamWatching();
  return {inviteUrl};
 }
 lastInvitation='';viewerSessionKey='';const expected=session+1;await leave(false,true);if(session!==expected)throw new DOMException('Room cancelled','AbortError');
 const generation=session,signal=controller.signal;
 const current=()=>{if(generation!==session||signal.aborted)throw new DOMException('Room cancelled','AbortError')};
 try{
  const identity=await createSourceIdentity(false);current();sourcePrivate=identity.privateKey;sourceKey=identity.publicKey;
  const hostAccess=privateHostAccess();
  const {response,data:created}=await roomRequest('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json',...(hostAccess?{'X-Create-Key':hostAccess}:{})},body:JSON.stringify({sourceKey,profile:CHAT_ROOM_PROFILE,...(config.roomLifetimeHours===DAY_ROOM_HOURS?{roomLifetimeHours:DAY_ROOM_HOURS}:{})})},signal);current();
  if(!response.ok)throw roomCreationError(response.status,created);
  if(created.profile!==CHAT_ROOM_PROFILE||created.sourceKey!==sourceKey)throw Error('The room response did not match the request.');
  await connectRoom({roomId:created.roomId,token:created.hostToken,sourceKey,profile:CHAT_ROOM_PROFILE,newListing:listing,pageTitle:name,expectedExpiresAt:created.expiresAtMs},'host',true,signal);current();
  const invite=new URL(location.origin+'/');invite.hash=new URLSearchParams({room:created.roomId,join:created.viewerToken,source:sourceKey,mode:CHAT_ROOM_PROFILE}).toString();
  const saved=await ownerRooms.save({roomId:created.roomId,sourceKey,privateKey:identity.privateKey,token:created.hostToken,invitation:invite.href,expiresAt:created.expiresAtMs});current();
  if(saved)ownerRoomChanges?.postMessage('updated');
  else message('This browser could not save your way back. Keep this tab open to stay as the room owner.');
  offerHostInvitation(invite.href,true);hideOwnerReturn();
  $<HTMLInputElement>('clip-pictures-auto').checked=true;setAutomaticPictures(true);
  if($<HTMLInputElement>('stream-video-auto').checked)startStreamWatching();
  streamStatus('');
  return {inviteUrl:lastInvitation};
 }catch(error){if(generation===session)await leave();throw error}
}

function stopPublishing():Promise<void>{
 if(stoppingPublisher)return stoppingPublisher;
 const generation=session,lifetime=captureLifetime,source=independentSource,captureEnded=lifetime?.signal.reason instanceof CaptureEndedError;
 // End capture immediately; encoder finalization must not prolong sharing consent.
 captureCleanup?.();captureCleanup=undefined;preview.srcObject=null;syntheticCleanup?.();syntheticCleanup=undefined;
 stoppingPublisher=(async()=>{
 if(publishTimer){clearInterval(publishTimer);publishTimer=undefined}
 let error:unknown,videoState:MuxedTimingStatus['state']='finished';
 try{if(publisher){
  const current=publisher;publisher=undefined;let stopError:unknown,timing:MuxedTimingStatus|undefined;
  try{await current.stop()}catch(e){stopError=e;error=e}
  if(source){
   try{timing=await limit(current.muxedTimingSettled?.()||Promise.resolve(undefined),'Picture timing finalization',10000)}catch(e){stopError=stopError||e;error=error||e}
   videoState=classifyPictureEnding(timing,stopError,lifetime?.signal.reason);
   if(videoState==='failed'&&!error)error=Error('Picture production did not finish safely');
  }
 }}catch(e){error=error||e;videoState='failed'}
 finally{
  try{if(generation===session&&role==='host'){if(source)await source.finish({videoState,captureEnded});else await publishHead(true,generation,lifetime?.signal)}}catch(e){error=error||e}
  if(generation===session){publisherState='stopped';$('publisher-state').textContent='Cast stopped'}
  lifetime?.dispose();
  if(captureLifetime===lifetime)captureLifetime=undefined;
 }
 if(error&&!(error instanceof CaptureEndedError))throw error;
 })();
 return stoppingPublisher;
}
async function leave(preserveFeed=false,deleteDisk=false,keepStory=false,viewerAlreadySuspended=false,closeForSwitch=false){
 cancelSourceSwitch();
 // Rebuilding the room closes the desk peer link. A guest capture cannot be restarted from its old clones.
 if(captureChoice==='guest'&&moments.active){
  if(preserveFeed&&keepStory)idleHostOwner=storyOwner;
  keepStory=false;
  stopSharing();
 }
 if(!preserveFeed)guestPictureIntent=undefined;
 clipPictureRate.reset();
 $('room-live-waiting').hidden=true;edgeCapture.attach(undefined);if(!keepStory)edgeCapture.finish();edgeRoom?.close();edgeRoom=undefined;edgePlayer=undefined;edgeAudible=false;setPictureDeliveryPriority();
 reachNotice.reset();
 homeDirectory.clearHostReview();
 if(!preserveFeed){pageRenewal?.abort();pageRenewal=undefined;setPageConnection(null);authenticatedRoomTitle=false;reportRoomName='';showOwnRoomName('');}
 if(!preserveFeed){archiveSharedTarget={canScroll:()=>false};catchUp.clear();priorListingPosts.clear();}
 writingHistory?.close();writingHistory=undefined;memberHistory?.close();memberHistory=undefined;suspendMemberHistory(feed,config.memberHistory===1&&roomProfile===CHAT_ROOM_PROFILE);if(!preserveFeed)memberHistorySelected=undefined;
 if(!preserveFeed){captureEndedKind=undefined;memberWrites.reset();memberHydrateFailed=false;idleHostConnection.stop();idleHostOwner=undefined;}
 if(!preserveFeed)socialPlaybackAuthority.clear();
 videoReport.clearPeers();
 if(!preserveFeed){videoReport.reset();if(reportTimer!==undefined)clearTimeout(reportTimer);reportTimer=undefined;transferQueueFailure=null;for(const key of Object.keys(mediaQueueExpirations))delete mediaQueueExpirations[key];const panel=$<HTMLDetailsElement>('transfer-dashboard');if(panel)panel.open=false}transferDashboard?.suspend();
 storageController.detach();
 const exitingDurable=preserveFeed?undefined:durableViewing;
 if(!preserveFeed){releaseDurableOpening(exitingDurable);durableViewing=undefined;durableUntil=0;viewingRoomUntil=0;viewingStorageFailure='';finishReadingRestore();}
 archiveNetworkClose();archiveStart=undefined;archiveBoot=false;archiveHeads.clear();
 if(initialRetainedTimer!==undefined){clearTimeout(initialRetainedTimer);initialRetainedTimer=undefined;}
 retainedSourceChoice?.close();retainedSourceChoice=undefined;sourceChoiceBridge=undefined;
 if(preserveFeed)automaticFollowing.update(false);else automaticFollowing.veto();
 if(!preserveFeed){showHostedTranscriptionChoice();localEventProvenance.clear();representationWindow.clear();}
 composerScrollReserve.clear();
 if(preserveFeed)director.cancel();else director.reset();directorScroll.cancel();
 const keepMoments=keepStory&&preserveFeed&&!!storyOwner&&moments.active;
 const oldController=controller,oldRetained=retainedAudio,oldOwner=retainedOwner;
 // Begin the retained pause synchronously while its stable owner still holds
 // the grant, then cancel pending joins before waiting for native teardown.
 let retainedSettlement:Promise<unknown>|undefined;
 if(preserveFeed&&oldRetained)retainedSettlement=oldRetained.suspendNetwork();
 else {programme.setLive({sourceId:null,available:false,connected:false,decodable:false});retainedSettlement=oldRetained?.close();}
 leaving=true;hostRoomAccess.disconnect(!preserveFeed);clearRoomAccess();oldController.abort();
 if(closeForSwitch){
  programme.pause();
  audioPlayer.stop();viewer.stop();
  independentViewer?.pause();player.pause();
  ws?.close();
 }
 if(exitingDurable){programme.pause();await exitingDurable.flush();exitingDurable.close()}
 try{if(retainedSettlement)await retainedSettlement;}catch(error){leaving=false;throw error;}
 if(!preserveFeed){const oldArchive=archiveController;if(deleteDisk){const result=await oldArchive?.delete();if(oldArchive&&result!=='deleted')message('Could not delete this room’s saved programme audio.',true)}else await oldArchive?.close();if(archiveController===oldArchive){archiveController=undefined;archiveScope=undefined;archiveStore=undefined}archiveMissing=false}
 if(!preserveFeed||!oldRetained){if(retainedAudio!==oldRetained||retainedOwner!==oldOwner)throw Error('Retained source changed during leave');if(oldOwner)oldOwner.active=false;retainedOwner=undefined;retainedAudio=undefined;adaptiveRetainedAudio=undefined;retainedHead=undefined;}
 const oldLiveRoom=liveAudioRoom,oldLiveViewer=liveAudioViewer,oldModern=modernAudio;void audioSlot.cancel();liveAudioRoom=undefined;liveAudioViewer=undefined;modernAudio=undefined;oldLiveViewer?.close();if(oldModern)void oldModern.close();oldLiveRoom?.close();audioPolicy=undefined;audioControlCost.reset();lastActiveAudioProfile=undefined;lastAudioQualityDecision=undefined;policyAudioEpoch=null;roomDelivery.current.setLiveAudio({required:false});viewer.setAutomaticHeld(false);if(preserveFeed){programmePositions.detach();}else{retainedSourceSeen=false;programmePositions.clear();programme.reset();explicitProgrammePause=false;recordingClocks.clear();activeRecordingId=undefined;audioInterrupted=false;scoreReceipt=undefined}
 if(!keepMoments){storyConnection.stop();storyOwner=undefined;chatRoomExpiresAt=0;chatRoomDeadlineMono=0;}
 const retainedSource=keepMoments?transcriptSource:undefined;
 if(!preserveFeed)document.body?.classList?.remove('room-story');
 const preservePicture=preserveFeed&&$<HTMLInputElement>('clip-pictures-auto').checked;if(preserveFeed){audioPlayer.suspend();if(!viewerAlreadySuspended)viewer.suspend()}else{audioPlayer.stop();audioStage.clear();viewer.stop();viewer.clearTransfer();clipStage.clear();streamSoundEnabled=true;hostMonitorAllowed=false;hostMonitorStream=undefined;hostSoundIntent.reset();clipVideo.muted=true;clipAudio.muted=true;streamVideoAuto.checked=joinVideoAuto.checked}if(preserveFeed){pictures.suspend();programmePictures.suspend()}else {pictures.clear();programmePictures.clear();readingVideoFocus=false;videoFocus.clear()}exportPermissions.detach();selectedMediaShare?.authorityChanged();clipReader.clear();clipStillController.detach();audioController.detach();renditionController.detach();hostRenditionAudioGate.reset();$<HTMLInputElement>('clip-pictures-auto').checked=preservePicture;roomMessages.clear(preserveFeed);replayPending=false;matchPending=false;matchNotice='';lastStoryState='';aiRequests.detach();clipCaptionController.detach();commentaryController.detach();reportDesk.detach();reportRequests.detach();roomQuestions.clear();speechReadiness.clear();stopTranscript();transcriptSource=retainedSource;roomDelivery.leave(preserveFeed);
 const timelineHadFocus=!!$('room-timeline')?.contains(document.activeElement)||!!$('clip-player')?.contains(document.activeElement);
 const sessionHadFocus=!!$('session-panel')?.contains(document.activeElement);
 const previousRoom=joinedRoom,shouldDelete=!preserveFeed&&deleteDisk&&!!previousRoom,deleteId=previousRoom?.roomId??'',deleteKey=previousRoom?.sourceKey??'';let deletion:Promise<unknown>|undefined;if(!preserveFeed){matchContextView?.reset();storageDeleting=false;storageRetry=false;$<HTMLInputElement>('clip-storage-opt-in').checked=false;storageMessage='Temporary browser copies are off. Clips use memory only.'}if(shouldDelete)deletion=clips.deleteStorage(deleteId,deleteKey).then(()=>null,error=>error)
 $<HTMLInputElement>('homepage-source-note').value='';if(!keepMoments){$<HTMLInputElement>('moments-source-note').value='';$<HTMLInputElement>('moments-source-note').disabled=false}cancelClipOperation(keepMoments);if(preserveFeed){audioAssets.detach();clips.detach();transcripts.detach();commentary.detach();clipCaptions.detach();stills.detach();programmeStills.detach();matchRoom.detach();replays.detach()}else{audioAssets.clear();clips.clear();transcripts.clear();commentary.clear();clipCaptions.clear();stills.clear();programmeStills.clear();matchRoom.clearLeave();replays.clearLeave();timeline.clear();historicalPassages.clear();historyPositions.clear();timelineView.clear();clipOwners.clear()}renderClips();
 if(preserveFeed)for(const id of chatReady)keptPage?.replica?.forget(id);
 else feedGrid.reset();
 chatReady.clear();voice.interrupted(preserveFeed);guestPick=undefined;guestPending=undefined;guestOnAir=undefined;guestCaptureStream=undefined;deskOpen=undefined;guestFormOpen=false;desk.reset(preserveFeed);if(!preserveFeed)voiceView.clear();if(!preserveFeed){dramaScreen.stop();screenReading.enable(false);screenReadingTrack=undefined;showScreenReading();feed.clear();chatPanel.reset();$<HTMLInputElement>('chat-text').value='';person.reset();}
 pictureWatchdog.reset();
 leaving=true;session++;const generation=session;captureRequest++;forgetPending();
 const oldPublisher=publisher,oldSocket=ws,oldEngine=engine,oldPlayout=playout,oldAudio=testAudio,oldPlayer=player;
 const oldIndependentEngine=independentEngine,oldIndependentSource=independentSource,oldIndependentViewer=independentViewer;
 const oldUrl=oldPlayer.currentSrc || oldPlayer.src;
 controller=new AbortController();publisher=undefined;ws=undefined;engine=undefined;playout=undefined;testAudio=undefined;analyser=undefined;audioSignalPeak=0;audioToneDb=-120;
 independentEngine=undefined;independentSource=undefined;independentViewer=undefined;roomProfile=undefined;clipStartupModeForRoom='baseline';roomIceServers=[];
 oldIndependentSource?.close();oldIndependentViewer?.pause();
 oldController.abort();if(publishTimer)clearInterval(publishTimer);publishTimer=undefined;
 captureLifetime?.cancel(abortReason(oldController.signal));captureLifetime?.dispose();captureLifetime=undefined;
 roomInvitations.clear();
 const invitationName=document.getElementById('unified-invite-name') as HTMLInputElement|null;
 if(invitationName)invitationName.value='';
 clearManualRoomLink();
 captureCleanup?.();captureCleanup=undefined;syntheticCleanup?.();syntheticCleanup=undefined;
 if(!preserveFeed)hostSharing.clear();
 if(!closeForSwitch)oldSocket?.close();oldEngine?.close(preserveFeed?'reconnect':undefined);oldIndependentEngine?.close();try{oldPlayer.pause()}catch{}
 // Detach the old element before awaiting cleanup, so a replacement session owns a different player.
 player=oldPlayer.cloneNode(false) as HTMLVideoElement;player.controls=true;player.muted=false;player.removeAttribute('src');player.srcObject=null;oldPlayer.replaceWith(player);bindPlayerIntent();
 $('host-profile').textContent='';$('viewer-profile').textContent='Waiting for the source profile.';
 deliveryHealth.reset();demandSequence=-1;demandChangedAt=0;health={state:'Measuring',trend:'Unavailable'};$('delivery-report').textContent=healthReport(health);$('delivery-suggestion').classList.add('hidden');$('copy-delivery-status').textContent='';
 role=null;showListingChoices();sourcePrivate=undefined;sourceObjects=[];sourceEpoch='';headSequence=0;headChain=Promise.resolve();stoppingPublisher=undefined;latestHead=undefined;acceptedSequence=-1;acceptedEpoch='';peers.clear();peerStates.clear();laneStates.clear();membershipFloor=0;membershipRevisions.clear();peersEnabled=false;waitingForPeerPath.clear();skippedConnectionOptions=0;peerEvents=[];lastControlError='';processing=false;nextSequence=undefined;initAppended=false;wantsPlay=false;playing=false;receivedObjects=0;lastError='';analyser=undefined;audioSignalPeak=0;audioToneDb=-120;preview.srcObject=null;
 if(!preserveFeed){unifiedEntry.home();roomShell.home()}
 if(!preserveFeed&&(timelineHadFocus||(deleteDisk&&sessionHadFocus))){const target=document.getElementById('directory-heading')??$('join');try{target.focus({preventScroll:true})}catch{target.focus()}}display();
 try {
  await oldPublisher?.stop().catch(()=>{});
  try {await oldIndependentViewer?.close()}catch{/* Finish the remaining detached-session cleanup. */}
  try { await oldPlayout?.close(); } catch { /* Finish teardown even if playback cleanup fails. */ }
  await oldAudio?.close().catch(()=>{});
  const deletionError = await deletion;
  if (deletionError) {
   const warning = 'Could not delete this room’s temporary browser copies.';
   if (!closeForSwitch) throw Error(warning);
   message(warning, true);
  }
  if (shouldDelete && joinedRoom === previousRoom) joinedRoom = undefined;
 } finally {
  // Best effort applies only to the detached element and its old object URL.
  try { oldPlayer.pause();oldPlayer.srcObject=null;oldPlayer.removeAttribute('src');oldPlayer.load(); } catch {}
  if(oldUrl.startsWith('blob:'))URL.revokeObjectURL(oldUrl);
  if(generation===session){leaving=false;if(welcomeLocationPending)syncWelcomeLocation()}
 }
}
const invitationPageKeys=new Map<string,string>();
function invitationSession(room:string,lasting=false){
 let store:Storage|undefined;try{store=localStorage}catch{/* The key then lasts for this page. */}
 return invitationSessionKey(store,room,()=>{
  const key=invitationPageKeys.get(room)??randomKey();invitationPageKeys.set(room,key);return key;
 },Date.now(),lasting);
}
async function joinInvitation(invitation: string, forwarding = true, options: { recovery?: boolean; epoch?: number; rejoin?: boolean; device?:DeviceKey } = {}) {
 const resuming=!!options.recovery||(options.rejoin===true&&role==='viewer'&&invitation===lastInvitation&&!!viewerSessionKey);
 const url = roomEntryUrl(invitation,location.origin);
 invitation=url.href;
 const params = new URLSearchParams(url.hash.slice(1)), direct = parseDirectRoomLink(url.hash);
 const shortPage = parseShortPageLink(url.hash);
 if (shortPage && (url.search || url.pathname !== '/' || url.username || url.password)) throw Error('This lasting page invitation is unavailable.');
 const pagePost=shortPage?.post??(params.has('page')?params.get('post')??undefined:undefined);
 if(pagePost!==undefined&&!validSharedPost(pagePost))throw Error('This shared post link is invalid.');
 let linkedPost=direct?.post??pagePost;
 let ownerInvite=false;
 let id = shortPage?.roomId ?? params.get('room'), join = shortPage?.viewerToken ?? params.get('join'),
  key = params.get('source'), mode = shortPage ? CHAT_ROOM_PROFILE : params.get('mode');
 if (!options.recovery && pendingRoomEntry) throw new DOMException('Join cancelled', 'AbortError');
 const switching = !options.recovery && role && roomId && id && id !== roomId
  ? { abort: new AbortController(), committing: false } : undefined;
 if (switching) pendingRoomEntry = switching;
 const interactionAtEntry = sharedPostInteractionVersion, entrySession = session, entryController = controller;
 const signal = switching?.abort.signal ?? entryController.signal;
 let committed = false;
 const entryCurrent = () => entrySession === session && entryController === controller && !leaving &&
  !entryController.signal.aborted && !signal.aborted && (!options.recovery || options.epoch === recoveryEpoch);
 const retireEntry = () => { if (switching && !switching.committing) switching.abort.abort(); };
 if (switching) entryController.signal.addEventListener('abort', retireEntry, { once: true });

 try {
  if (!entryCurrent()) throw new DOMException('Join cancelled', 'AbortError');
  let directIdentity: Awaited<ReturnType<typeof directViewerSession>> | undefined;
  let commitIdentity: (() => void) | undefined;
  let resumeDirect=false;
  if (params.has('share')) {
   if (!direct || url.search) throw Error('This room link is invalid');
   if (!resuming && (config.viewerResume||config.approvalEntry===1)) {
    let store: Storage | undefined;
    try { store = sessionStorage; } catch { /* A page session still works. */ }
    if (switching) {
     const preparedIdentity = await prepareDirectViewerSession(store, direct.roomId, () => invitationSession(direct.roomId), entryCurrent);
     directIdentity = preparedIdentity;
     commitIdentity = preparedIdentity.commit;
    } else directIdentity = await directViewerSession(store, direct.roomId, () => invitationSession(direct.roomId), entryCurrent);
   }
   if (!entryCurrent()) throw new DOMException('Join cancelled', 'AbortError');
   const resolveKey = resuming ? viewerSessionKey : directIdentity?.key;
   // The coordinator still checks that a remembered browser and link were admitted together.
   resumeDirect=config.approvalEntry===1&&directIdentity?.remembered===true;
   const { response, data } = await roomRequest('/api/directory', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'direct-resolve', roomId: direct.roomId, token: direct.capability,
     ...(config.roomSharing===1?{resume:resuming||resumeDirect}:{}),
     ...(resolveKey ? { viewerSessionKey: resolveKey } : {}) }),
   }, signal);
   if (!entryCurrent()) throw new DOMException('Join cancelled', 'AbortError');
   if (!response.ok) {
    if (options.recovery) retireDeniedRecovery(response.status, direct.roomId);
    // A member or post link shows the room. Its holder asks the sharer from the card on Home (ADR-128).
    if (data.code === 'approval-needed') homeDirectory.linked(data.room, direct.capability,direct.roomId);
    throw new RoomTicketError(response.status, data.error || 'This room link is unavailable', data.code);
   }
   id = direct.roomId;
   join = direct.capability;
   key = data.sourceKey;
   mode = data.profile || null;
   ownerInvite=data.ownerInvite===true;
   if(ownerInvite)linkedPost=undefined;
  }
  if (mode !== null && mode !== INDEPENDENT_AUDIO_PROFILE && mode !== CHAT_ROOM_PROFILE) {
   throw Error('This invitation uses an unsupported sound mode. Open its original app.');
  }
  if (switching && roomProfile === CHAT_ROOM_PROFILE && mode !== CHAT_ROOM_PROFILE) {
   throw Error('Open this earlier room link in a separate tab to keep your current room.');
  }
  if (mode === CHAT_ROOM_PROFILE) {
   checkRoomCapabilities();
   if (config.roomChatVersion !== 1 || config.chatRoomProfile !== CHAT_ROOM_PROFILE) {
    throw Error('This watch room is not supported by this service.');
   }
  } else checkViewerCapabilities();
  if (!id || !join || !/^[A-Za-z0-9_-]{43}$/.test(join) || (!shortPage && (!key || !/^[A-Za-z0-9_-]{43}$/.test(key)))) {
   throw Error('The room link is incomplete');
  }
  let invitedPage: Awaited<ReturnType<typeof openInvitedPage>> | undefined;
  const isPage=!!shortPage||params.has('page');
  const joinViewerKey = options.device?.key??(resuming ? viewerSessionKey : config.viewerResume||config.approvalEntry===1
   ? directIdentity?.key ?? (invitation === lastInvitation && viewerSessionKey ? viewerSessionKey : invitationSession(id,isPage)) : '');
  if(isPage){
   if((!shortPage&&(params.get('page')!=='1'||params.getAll('page').length!==1))||direct||mode!==CHAT_ROOM_PROFILE||config.persistentPages!==1)throw Error('This lasting page invitation is unavailable.');
   try{
    invitedPage=await openInvitedPage(id,key,join,{controlOrigin,signal},config.approvalEntry===1?joinViewerKey:undefined);
   }catch(error){
    if(error instanceof Error&&'status' in error&&typeof error.status==='number'){
     const code='code' in error?error.code:undefined;
     if(code==='page-deleted'||code==='invitation-used'||code==='invitation-gone'||code==='link-unavailable')
      throw new RoomTicketError(error.status,error.message,code);
     // Older coordinators use this uncoded denial once a removed invitation is absent from the room.
     if(!code&&error.status===403&&error.message==='Page credentials required')
      throw new RoomTicketError(403,'This room link is unavailable.','link-unavailable');
    }
    if(error instanceof Error&&'code' in error&&error.code==='approval-needed'){
     if(!entryCurrent())throw new DOMException('Join cancelled','AbortError');
     homeDirectory.linked('room' in error?error.room:undefined,join,id);
     throw new RoomTicketError(403,error.message,'approval-needed');
    }
    throw error;
   }
   if(!entryCurrent())throw new DOMException('Join cancelled','AbortError');
   if(options.device){
    await preparePair(invitedPage.connection,options.device);
    if(!entryCurrent())throw new DOMException('Join cancelled','AbortError');
   }else if(invitedPage.connection.deviceId&&(!resuming||currentPageConnection()?.deviceId!==invitedPage.connection.deviceId||!invitedPage.connection.keeping)){
    throw Error('Use Pair another device to open this room.');
   }
   key=invitedPage.connection.sourceKey;
   ownerInvite=invitedPage.epoch.ownerInvite===true;
   if(ownerInvite)linkedPost=undefined;
   if(shortPage)invitation=privatePageLink(url.origin,id,key,join,linkedPost);
  }
  if(!key)throw Error('The room link is incomplete');
  const info: RoomConnectionInfo = { roomId: id, token: join, sourceKey: key, profile: mode ?? undefined, resume: resuming||resumeDirect };
  if(invitedPage){
   info.expectedExpiresAt=invitedPage.epoch.expiresAtMs;
   info.page=invitedPage.connection;
  }
  const replace = async (prepared?: ReadyRoomSocket) => {
   if (!entryCurrent()) throw new DOMException('Join cancelled', 'AbortError');
   if (prepared?.switching) prepared.welcome.assertReady();
   committed = true;
   if (switching) switching.committing = true;
   if (!options.recovery) {
    cancelRecovery();
    pictureEpisodes = 0;
    pictureLimitNotified = false;
    pictureWatchdog.reset();
   }
   const preserve = !!role && roomId === info.roomId && sourceKey === info.sourceKey && lastInvitation === invitation;
   const sameStoredRoom = joinedRoom?.roomId === info.roomId && joinedRoom?.sourceKey === info.sourceKey;
   const freshChoices = { video: $<HTMLInputElement>('join-video-auto').checked,
    pictures: $<HTMLInputElement>('join-pictures-auto').checked };
   const expected = session + 1;
   await leave(preserve, !sameStoredRoom, false, !!prepared, !!prepared?.switching);
   if (session !== expected || (options.recovery && options.epoch !== recoveryEpoch)) {
    throw new DOMException('Join cancelled', 'AbortError');
   }
   if (prepared?.switching) prepared.welcome.assertReady();
   lastInvitation = invitation;
   viewerSessionKey = joinViewerKey;

   wantsPlay = options.recovery ? recoveryIntent : !direct||ownerInvite;
   const freshStoryRoom = mode === CHAT_ROOM_PROFILE && !preserve && !options.recovery;
   if (freshStoryRoom) {
    $<HTMLInputElement>('stream-video-auto').checked = freshChoices.video;
    $<HTMLInputElement>('clip-pictures-auto').checked = freshChoices.pictures;
   }
   if (!options.recovery) {
    memberHistorySelected = linkedPost;
    programmePictures.setTarget(linkedPost);
   }
   if (!ownerInvite&&(direct||pagePost)&&freshStoryRoom) {
    programme.pause();
    const canScrollToPost=() => {
     const active = document.activeElement as HTMLElement | null;
     return sharedPostInteractionVersion === interactionAtEntry &&
      !active?.matches('input,textarea,select,[contenteditable="true"]');
    };
    archiveSharedTarget={reference:linkedPost,canScroll:canScrollToPost};
    timelineView.setSharedPost(linkedPost?.startsWith('saved:')?undefined:linkedPost,canScrollToPost);
   }
   const preserved: PreservedRoom | undefined = preserve
    ? { roomId: info.roomId, sourceKey: info.sourceKey, owner: retainedOwner, bridge: retainedAudio } : undefined;
   await connectRoom(info, 'viewer', forwarding, controller.signal, undefined, preserved, prepared);
   if (session !== expected) throw new DOMException('Join cancelled', 'AbortError');
   commitIdentity?.();
   setTuneIn('off');
   if (freshStoryRoom) {
    if (ownerInvite||!direct&&!pagePost) programme.backToLive();
    setAutomaticPictures(freshChoices.pictures);
    if (freshChoices.video) startStreamWatching();
   }
   if (config.testMode && roomProfile !== CHAT_ROOM_PROFILE) enableAudioMeasurement();
  };
  if (options.recovery) await withRecoverySocket(info, 'viewer', forwarding, joinViewerKey, replace);
  else if (switching && mode === CHAT_ROOM_PROFILE) {
   await withRoomSwitchSocket(info, forwarding, joinViewerKey, signal, entryCurrent, replace);
  } else await replace();
 } catch (error) {
  if (!committed && signal.aborted) throw abortReason(signal);
  if (switching?.committing && mode === CHAT_ROOM_PROFILE) throw new CommittedRoomSwitchError(error);
  throw error;
 } finally {
  if (switching) {
   entryController.signal.removeEventListener('abort', retireEntry);
   if (pendingRoomEntry === switching) pendingRoomEntry = undefined;
  }
 }
}

let pendingRoomEntry: { abort: AbortController; committing: boolean } | undefined;
function pendingRoomEntryCommitting() { return pendingRoomEntry?.committing === true; }
function cancelPendingRoomEntry() {
 if (!pendingRoomEntry) return false;
 if (!pendingRoomEntry.committing) pendingRoomEntry.abort.abort();
 return true;
}

class CommittedRoomSwitchError extends Error {
 constructor(cause: unknown) { super('The connection changed while switching rooms. Try opening the new room again.', {cause}); }
}

async function withRoomSwitchSocket(
 info: RoomConnectionInfo, forwarding: boolean, viewerKey: string, signal: AbortSignal,
 current: () => boolean, replace: (prepared: ReadyRoomSocket) => Promise<void>,
) {
 let socket: WebSocket | undefined, welcome: RecoveryWelcome | undefined;
 try {
  let ticket: string | undefined;
  for (let attempt = 0; ; attempt++) {
   ticket = config.socketAuth === 'ticket' ? await requestRoomTicket(info, 'viewer', forwarding, viewerKey, signal) : undefined;
   if (!current()) throw new DOMException('Join cancelled', 'AbortError');
   socket = new WebSocket(signalUrl(), ticket ? ['semk2', ticket] : undefined);
   try {
    await awaitOpenRecoverySocket(socket, signal);
    break;
   } catch (error) {
    // An upgrade rejection can hide a capacity race. A fresh ticket diagnoses it.
    if (!ticket || attempt > 0 || !current()) throw error;
   }
  }
  const candidate = socket;
  if (!current()) throw new DOMException('Join cancelled', 'AbortError');
  welcome = await awaitRoomSwitchWelcome(candidate, signal, {...info,allowKeepingPeer:!!info.page&&config.approvalEntry===1},
   () => candidate.send(roomAuthentication(info, 'viewer', forwarding, viewerKey)));
  await replace({ socket: candidate, ticket, welcome, switching: true });
 } catch (error) {
  if (error instanceof RoomAdmissionError) {
   const ended = error.code === 'room-ended' || error.code === 'room-expired' || error.code === 'room-sharing-stopped';
   throw new RoomTicketError(ended ? 410 : ['room-host-away','room-waiting-for-share'].includes(error.code)?503:403, error.message, error.code);
  }
  throw error;
 } finally {
  welcome?.dispose();
  if (socket && ws !== socket) socket.close();
 }
}
async function restoreHostConnection(owner:StoryOwner,keepStory:boolean){
 const page=currentPageConnection();
 const info:RoomConnectionInfo={...(page?.roomId===owner.roomId?{page}:{}),roomId:owner.roomId,sourceKey:owner.sourceKey,token:owner.token,profile:CHAT_ROOM_PROFILE,
  expectedExpiresAt:owner.expiresAt,expectedDeadlineMono:owner.deadlineMono};
 const requireOwner=()=>{
  if(idleHostOwner!==owner&&!(keepStory&&storyOwner===owner&&moments.active))
   throw new DOMException('Room reconnection cancelled','AbortError');
  if(!hostOwnerUnexpired(owner))
   throw new RoomTicketError(410,'This room has expired.','room-expired');
 };
 requireOwner();
 const expected=session+1;
 const operation=withRecoverySocket(info,'host',true,'',async prepared=>{
   requireOwner();
   if(hostLeavePending)throw new DOMException('Room reconnection cancelled','AbortError');
   await leave(true,false,keepStory,!!prepared);
   requireOwner();
   if(session!==expected||hostLeavePending)throw new DOMException('Room reconnection cancelled','AbortError');
   sourcePrivate=owner.privateKey;sourceKey=owner.sourceKey;
   await connectRoom(info,'host',true,controller.signal,undefined,undefined,prepared);
   requireOwner();
   if(session!==expected)throw new DOMException('Room reconnection cancelled','AbortError');
 });
 hostRestore=operation;
 try{
  await operation;
  if(keepStory&&idleHostOwner===owner&&session===expected)finishIdleHostRecovery(owner);
 }catch(error){
  if(keepStory&&idleHostOwner===owner){
   const terminal=hostRecoveryDenied(error);
   if(terminal){idleHostOwner=undefined;endHostRecovery('Room access ended.',terminal);}
  }
  throw error;
 }finally{
  if(hostRestore===operation)hostRestore=undefined;
  if(keepStory&&idleHostOwner===owner&&!hostLeavePending)reconnectIdleHost(owner);
 }
}
async function retryStoryRecording(){
 const owner=storyOwner,expected=session;
 if(!owner||!storyOwnerCurrent(owner)||!moments.active||role!=='host'||ws?.readyState!==WebSocket.OPEN)throw Error('Room is unavailable');
 const choices={audio:$<HTMLInputElement>('clip-audio-opt-in').checked,pictures:$<HTMLInputElement>('clip-still-opt-in').checked,captions:$<HTMLInputElement>('clip-caption-opt-in').checked,commentary:$<HTMLInputElement>('commentary-opt-in').checked};
 const restarted=await moments.restartRecording();
 if(storyOwner!==owner||!storyOwnerCurrent(owner)||!moments.active||session!==expected||role!=='host'||ws?.readyState!==WebSocket.OPEN)throw new DOMException('Room reconnection cancelled','AbortError');
 if(!restarted){audioInterrupted=true;renderProgramme();throw Error('Screen recording could not restart after reconnecting.');}
 syncScreenReading();
 audioController.enable(choices.audio);clipStillController.enable(choices.pictures);clipCaptionController.enable(choices.captions);commentaryController.enable(choices.commentary);reportDesk.enable(choices.commentary);
 prepareSourceSpeech(transcriptSource);moments.wake();
}
async function renewStoryConnection(){
 const owner=storyOwner;if(!owner||!moments.active)return;
 const expected=session+1;
 await restoreHostConnection(owner,true);
 if(storyOwner!==owner||!moments.active||session!==expected)return;
 offerHostInvitation(owner.invitation,false);
 await retryStoryRecording();
}
// Returning from the homepage starts a fresh host session with its saved identity.
const ownerRooms=createOwnerRoomStore();
let offeredOwnerRoom='',ownerReturnVersion=0,ownerExpiryTimer:ReturnType<typeof setTimeout>|undefined;
let ownerRoomChanges:BroadcastChannel|undefined;
try{if(typeof window.BroadcastChannel==='function'){ownerRoomChanges=new window.BroadcastChannel('same-end-owner-room-updated');ownerRoomChanges.onmessage=()=>{void offerOwnerReturn()}}}catch{}
function hideOwnerReturn(){
 ownerReturnVersion++;offeredOwnerRoom='';$('owner-return').classList.add('hidden');
 if(ownerExpiryTimer!==undefined)clearTimeout(ownerExpiryTimer);
 ownerExpiryTimer=undefined;
}
async function offerOwnerReturn(){
 const href=location.href,route=parsePublicRoomRoute(location.search||'',location.hash);
 const version=++ownerReturnVersion,record=await ownerRooms.load(route.kind==='target'?route.roomId:undefined);
 if(version!==ownerReturnVersion||href!==location.href)return;
 hideOwnerReturn();
 if(!record||role||route.kind==='invalid'||parseInvitationLink(location.hash)||isCompleteInvitation(location.hash)||parseDirectRoomLink(location.hash))return;
 offeredOwnerRoom=record.roomId;
 const end=new Date(record.expiresAt),day=end.toDateString()===new Date().toDateString()?'':end.toLocaleDateString([],{weekday:'long'});
 $('owner-return-text').textContent=`Scheduled to end at ${end.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}${day?' on '+day:''}.`;
 $('owner-return').classList.remove('hidden');
 ownerExpiryTimer=setTimeout(()=>{void offerOwnerReturn()},Math.max(1,record.expiresAt-Date.now()));
}
async function forgetOwnerRoom(id:string){
 if(!id)return;
 programmeListing.forget(id);
 hideOwnerReturn();
 await ownerRooms.clear(id);ownerRoomChanges?.postMessage('updated');
 await offerOwnerReturn();
}
async function returnToOwnerRoom(){
 const requested=offeredOwnerRoom;
 if(!requested||role)return;
 const actionSession=session,actionSignal=controller.signal;
 const record=await ownerRooms.load(requested);
 const current=()=>session===actionSession&&!actionSignal.aborted&&!role;
 if(!current())throw new DOMException('Room return cancelled','AbortError');
 if(!record){await offerOwnerReturn();throw Error('That room is no longer saved on this browser.')}
 const matches=await matchesOwnerSigningKey(record);
 if(!current())throw new DOMException('Room return cancelled','AbortError');
 if(!matches){await forgetOwnerRoom(requested);throw Error('The saved owner key is unavailable.')}
 const stillSaved=await ownerRooms.load(requested);
 if(!current())throw new DOMException('Room return cancelled','AbortError');
 if(!stillSaved||stillSaved.token!==record.token||stillSaved.sourceKey!==record.sourceKey){await offerOwnerReturn();throw Error('That room is no longer saved on this browser.')}
 sourcePrivate=record.privateKey;
 try{
  await connectRoom({roomId:record.roomId,sourceKey:record.sourceKey,token:record.token,profile:CHAT_ROOM_PROFILE,expectedExpiresAt:record.expiresAt,restoreOwner:true},'host',true,actionSignal);
 }catch(error){
  if(error instanceof RoomTicketError&&terminalRoomTicket(error)){
   await forgetOwnerRoom(requested);throw Error('That room is no longer available to this owner.');
  }
  await offerOwnerReturn();throw error;
 }
 if(role==='host'&&session===actionSession&&roomId===record.roomId){
  offerHostInvitation(record.invitation,false);
  hideOwnerReturn();updateUnifiedInvite();message('You are back in your room.');
 }
}

function finishIdleHostRecovery(owner:StoryOwner){
 chatRoomExpiresAt=owner.expiresAt;chatRoomDeadlineMono=owner.deadlineMono;
 offerHostInvitation(owner.invitation,false);
 idleHostOwner=undefined;
 roomShell.hostRecovery(null);
}
async function renewIdleHostConnection(){
 const owner=idleHostOwner;if(!owner)return;
 if(hostRestore)await hostRestore.catch(()=>{});
 if(idleHostOwner!==owner||hostLeavePending)return;
 const expected=session+1;
 await restoreHostConnection(owner,false);
 if(idleHostOwner===owner&&session===expected)finishIdleHostRecovery(owner);
}
// Viewer recovery uses its own in-memory secret for this invitation.
// Cancellation invalidates both pending timers and every awaited recovery step.
const ROOM_PEER_WAIT='Back in the room. Reconnecting to other people…';
function clearPeerWaitIfReady(){
 const notice=$('message');
 if(role!=='viewer'||!peersEnabled||ws?.readyState!==WebSocket.OPEN||
     notice?.textContent!==ROOM_PEER_WAIT||notice.classList.contains('error'))return;
 if(healthyEmptyChat()||hasUsablePeer())message('');
}
function cancelRecoveryTimer(){
 pictureTimer=false;
 if(recoveryTimer!==undefined)clearTimeout(recoveryTimer);
 recoveryTimer=undefined;
 clearPeerWaitIfReady();
}
function cancelRecovery(){
 pictureJoining=false;
 recoveryEpoch++;
 cancelRecoveryTimer();
 if(stabilityTimer!==undefined)clearTimeout(stabilityTimer);
 stabilityTimer=undefined;
 recoveryAttempts=0;
 recoveryRunning=false;
 recoveryAgain=false;
 if(!uiBusy)$('cancel-action').classList.add('hidden');
}
function hasUsablePeer(){
 return roomProfile===CHAT_ROOM_PROFILE?[...chatReady].some(id=>peers.has(id)):[...peers.values()].some(p=>(p.role==='host'||p.forwarding)&&peerStates.get(p.id)==='connected');
}
function markStableLater(){
 if(stabilityTimer!==undefined||roomProfile===CHAT_ROOM_PROFILE)return;
 const epoch=recoveryEpoch,generation=session;
 const objectCount=()=>Number(independentViewer?.stats().receivedObjects??receivedObjects);
 const frameCount=()=>{
  try{return typeof player.getVideoPlaybackQuality==='function'?player.getVideoPlaybackQuality().totalVideoFrames:undefined}catch{return undefined}
 };
 const startObjects=objectCount(),startFrames=frameCount(),startTime=player.currentTime;
 stabilityTimer=setTimeout(()=>{
  stabilityTimer=undefined;
  if(epoch!==recoveryEpoch||generation!==session||!hasUsablePeer()||objectCount()<=startObjects)return;
  const frames=frameCount();
  const pictureAdvanced=startFrames!==undefined&&frames!==undefined?frames>startFrames:player.currentTime>startTime;
  if(!wantsPlay||pictureAdvanced)recoveryAttempts=0;
 },30000);
}
function pictureObservation():PictureObservation {
 const state=independentViewer?.pictureWatchSnapshot?.();
 const usable=[...peers.values()].some(peer=>{const lanes=laneStates.get(peer.id);return (peer.role==='host'||peer.forwarding)&&lanes?.audio==='connected'&&lanes.muxed==='connected'});
 return {time:performance.now(),eligible:role==='viewer'&&document.visibilityState==='visible'&&wantsPlay&&usable&&!!state?.eligible,
  audioTime:typeof state?.audioTime==='number'?state.audioTime:NaN,
  presentedFrames:typeof state?.presentedFrames==='number'?state.presentedFrames:NaN};
}
function cancelPictureRecovery(){
 if(!pictureTimer&&!pictureJoining)return;
 const joining=pictureJoining,attempts=recoveryAttempts;cancelRecovery();recoveryAttempts=attempts;pictureWatchdog.reset();
 if(joining)controller.abort();
}
function samplePictureWatchdog(){
 const observation=pictureObservation();
 if(pictureTimer&&!pictureWatchdog.stillStalled(observation))cancelPictureRecovery();
 if(pictureJoining)return;
 if(pictureWatchdog.sample(observation)){
  if(pictureEpisodes<3)scheduleRecovery('picture');
  else if(!pictureLimitNotified){pictureLimitNotified=true;message('Picture recovery stopped. Use Rejoin live to try again.',true);}
 }
}
function healthyEmptyChat(){return role==='viewer'&&roomProfile===CHAT_ROOM_PROFILE&&peersEnabled&&ws?.readyState===WebSocket.OPEN&&peers.size===0}
const NETWORK_RECOVERY_ATTEMPTS=6, PICTURE_RECOVERY_ATTEMPTS=3, RECOVERY_BACKOFF_MAX_MS=8000, PEER_PATH_WAIT_MS=15000;
function scheduleRecovery(reason:'network'|'picture'='network'){
 const attemptLimit=reason==='picture'?PICTURE_RECOVERY_ATTEMPTS:NETWORK_RECOVERY_ATTEMPTS;
 // A deliberately kept page can spend the night alone. Back off while the
 // network is down and honour Stop, Leave and a definitive loss of access.
 const keeping=()=>reason==='network'&&!!currentPageConnection()?.keeping&&currentPageConnection()?.roomId===roomId;
 if(!config?.viewerResume||role!=='viewer'||!lastInvitation||!viewerSessionKey||leaving||healthyEmptyChat())return;
 if(stabilityTimer!==undefined)clearTimeout(stabilityTimer);
 stabilityTimer=undefined;
 if(recoveryAttempts>=attemptLimit&&!keeping()){if(!uiBusy)$('cancel-action').classList.add('hidden');message('Automatic reconnection stopped. Open Room settings to reconnect.',true);return;}
 if(recoveryRunning){if(reason==='network')recoveryAgain=true;return;}
 if(recoveryTimer!==undefined)return;
 if(reason==='picture'&&(pictureEpisodes>=3||!pictureWatchdog.stillStalled(pictureObservation())))return;
 if(reason==='picture'||recoveryAttempts===0){recoveryIntent=wantsPlay;recoveryForwarding=selectedForwarding();}
 const epoch=recoveryEpoch,invitation=lastInvitation;
 const delay=recoveryAttempts>=attemptLimit?60_000:Math.min(RECOVERY_BACKOFF_MAX_MS,2000*2**recoveryAttempts);
 pictureTimer=reason==='picture';
 recoveryTimer=setTimeout(()=>{
  recoveryTimer=undefined;pictureTimer=false;
  if(epoch!==recoveryEpoch||role!=='viewer'||healthyEmptyChat()||recoveryAttempts>=attemptLimit&&!keeping())return;
  if(reason==='picture'&&(pictureEpisodes>=3||!pictureWatchdog.stillStalled(pictureObservation())))return;
  if(reason==='picture'){pictureEpisodes++;pictureJoining=true;}
  recoveryRunning=true;
  recoveryAgain=false;
  recoveryAttempts++;
  $('cancel-action').classList.remove('hidden');
  const prompt=reason==='picture'?'Reconnecting picture. Sound may briefly stop.':'Reconnecting to the room…';
  message(prompt);
  void joinInvitation(invitation,recoveryForwarding,{recovery:true,epoch}).then(()=>{
   if(epoch!==recoveryEpoch)return;
   if(!uiBusy)$('cancel-action').classList.add('hidden');
   if($('message').textContent===prompt){
    message(healthyEmptyChat()||hasUsablePeer()?'':ROOM_PEER_WAIT);
   }
   if(keeping()&&(healthyEmptyChat()||hasUsablePeer()))recoveryAttempts=0;
   // A joined socket alone does not prove that a supplier path exists.
   if((!hasUsablePeer()&&!healthyEmptyChat())||recoveryAgain){
    recoveryTimer=setTimeout(()=>{
     recoveryTimer=undefined;
     if(epoch===recoveryEpoch&&!hasUsablePeer()&&!healthyEmptyChat())scheduleRecovery();
    },PEER_PATH_WAIT_MS);
   }
  }).catch(async error=>{
   if(epoch!==recoveryEpoch)return;
   if(keeping()&&error instanceof RoomTicketError&&terminalRoomTicket(error)){
    const page=currentPageConnection()!;
    cancelRecovery();lastInvitation=viewerSessionKey='';
    if(page.deviceId)await roomDevices?.removed(page).catch(()=>{});
    if(currentPageConnection()!==page)return;
    await leave();showEndedRoomHome(error.code??'link-unavailable');
    return;
   }
   if(reason==='picture'){if(!uiBusy)$('cancel-action').classList.add('hidden');message('Picture reconnection did not finish. Use Rejoin live to try again.',true);return;}
   if(recoveryAttempts>=attemptLimit&&!keeping()){if(!uiBusy)$('cancel-action').classList.add('hidden');message('Automatic reconnection stopped. Open Room settings to reconnect.',true);return;}
   recoveryRunning=false;
   role='viewer';
   scheduleRecovery();
  }).finally(()=>{if(epoch===recoveryEpoch){recoveryRunning=false;pictureJoining=false;}});
 },delay);
}
// A kept device may have reached the long retry interval while offline.
// Expedite only a pending network retry. Never revive a cancelled join.
window.addEventListener('online',()=>{
 if(role!=='viewer'||!currentPageConnection()?.keeping||recoveryTimer===undefined||
    recoveryRunning||pictureTimer||leaving||ws?.readyState===WebSocket.OPEN)return;
 cancelRecoveryTimer();recoveryAttempts=0;scheduleRecovery();
});
// NetworkInformation may change merely because its quality estimate changed.
// Rejoin on a reported interface change or an already-unusable supplier path.
try{
 const connection=(navigator as Navigator & {connection?:EventTarget & {type?:string}}).connection;
 let previousType=connection?.type;
 connection?.addEventListener?.('change',()=>{
  audioPolicy?.resetPath();audioControlCost.reset();const currentType=connection.type;
  const changed=!!previousType&&!!currentType&&previousType!=='unknown'&&currentType!=='unknown'&&previousType!==currentType;
  previousType=currentType;
  if(changed&&roomProfile===CHAT_ROOM_PROFILE){audioPolicy?.resetPath();lastAudioQualityDecision=undefined;audioControlCost.reset();roomDelivery.current.resetLiveAudio();viewer.setAutomaticHeld(roomDelivery.current.liveAudioHealth(performance.now()).critical);for(const id of chatReady)liveAudioRoom?.newPath(id)}
  if(changed||(roomProfile!==CHAT_ROOM_PROFILE&&!hasUsablePeer()))scheduleRecovery();
 });
}catch{/* Optional browser hint; socket and peer loss remain available. */}
function enableAudioMeasurement(){
 if(testAudio||(independentViewer&&!independentViewer.audioElement()))return;const target=independentViewer?.audioElement()||player;testAudio=new AudioContext();analyser=testAudio.createAnalyser();const source=testAudio.createMediaElementSource(target);source.connect(analyser);analyser.connect(testAudio.destination);void testAudio.resume();
}
/** Read-only diagnostics, exposed only by the explicit test-mode API. */
function testProgrammeAudioState({includeMetadata=false}:{includeMetadata?:boolean}={}) {
 const status=modernAudio?.controller.status();
 const headMetrics=includeMetadata ? (['aac96','aac48mono'] as const).map(profile=>{
  const head=liveAudioRoom?.currentRenditionHead(profile);
  if(!head)return {profile,available:false};
  const seconds=head.media.reduce((sum,item)=>sum+item[2],0)/head.map.timescale;
  return {
   profile,available:true,state:head.state,timescale:head.map.timescale,
   cache:liveAudioRoom?.renditionCacheStatus?.(profile)??null,
   payloadBytesPerSecond:seconds>0?head.media.reduce((sum,item)=>sum+item[3],0)/seconds:null
  };
 }) : [];
 return {
  qualityDecision:lastAudioQualityDecision?{...lastAudioQualityDecision}:null,
  qualityDiagnostics:includeMetadata?audioPolicy?.diagnosticSnapshot()??null:null,
  stageDiagnostics:includeMetadata?modernAudio?.controller.diagnosticSnapshot()??null:null,
  recovery:includeMetadata&&status?{intent:status.programmeIntent,depleted:status.depleted,hasVerifiedPlayback:status.hasVerifiedPlayback,attempts:status.recoveryAttempts,nextAllowedAtMs:status.recoveryNextAt,maintenance:status.recoveryMaintenance,detail:String(status.detail??'').replace(/(?:https?|wss?):\/\/\S+/gi,'[URL]').slice(0,160)}:null,
  controlBytesPerSecond:includeMetadata?audioControlCost.estimate(performance.now()):null,
  headMetrics,
  sourceCurrentTime:status?.sourceCurrentTime??null,
  profile:status?.profile??null,
  recordingId:status?.recordingId??null,
  epochId:status?.epochId??null,
  transition:status?.transition??null,
  control:status?.control??null,
  playhead:modernAudio?.controller.element().currentTime??null,
  bufferSeconds:status?.bufferSeconds??null,
  verifiedMediaObjects:status?.verifiedMediaObjects??0,
  verifiedPayloadBytesPerSecond:status?.verifiedPayloadBytesPerSecond??null,
  audioGraphLeased:audioGraphOwner.leased(),
  optionalSource:audioSlot.status(),
  delivery:roomDelivery.current.liveAudioHealth(performance.now())
 };
}
function snapshot(){
 if(analyser){const data=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(data);for(const x of data)audioSignalPeak=Math.max(audioSignalPeak,Math.abs(x));const bins=new Float32Array(analyser.frequencyBinCount);analyser.getFloatFrequencyData(bins);audioToneDb=Math.max(audioToneDb,bins[Math.round(440*analyser.fftSize/testAudio!.sampleRate)]||-120)}
 const media=activeStats()||{},rawStats=activeEngine()?.stats()||{},stats=Object.fromEntries(Object.entries(rawStats).filter(([key])=>!key.endsWith('.pendingPutBytes')&&!key.endsWith('.pendingPutCount')&&!key.endsWith('.pendingInit')));
 return {joined:!!role,role,profile:roomProfile||'standard',clipStats:{memoryBytes:clips.used,diskBytes:clips.diskBytes,storageEnabled:clips.storageEnabled()},publisherState,playbackState,presentedFrames:Number(media.presentedFrames||0),playhead:Number(media.currentTime||0),bufferedSeconds:Number(media.bufferedSeconds||0),paused:player.paused,audioSignalPeak:Number(audioSignalPeak.toFixed(4)),audioToneDb:Number(audioToneDb.toFixed(1)),routes:stats.route&&stats.route!=='unknown'?[String(stats.route)]:[],peers:peers.size,peerEvents:[...peerEvents],lastControlError,receivedObjects:independentViewer?Number(media.receivedObjects||0):receivedObjects,audioState:media.audioState,peerStats:stats,errors:lastError?[lastError]:[]};
}
async function synthetic(){
 const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const ctx=canvas.getContext('2d')!;let frame=0;
 const draw=setInterval(()=>{ctx.fillStyle='#12372c';ctx.fillRect(0,0,640,360);ctx.fillStyle='#f2bc42';ctx.fillRect((frame*7)%580,100,60,60);ctx.fillStyle='white';ctx.font='32px sans-serif';ctx.fillText('Same End '+frame,25,290);frame++},50);
 const audio=new AudioContext({sampleRate:48000}),osc=audio.createOscillator(),gain=audio.createGain(),dest=audio.createMediaStreamDestination();osc.frequency.value=440;gain.gain.value=.2;osc.connect(gain);gain.connect(dest);osc.start();await audio.resume();
 const stream=canvas.captureStream(20);stream.addTrack(dest.stream.getAudioTracks()[0]);syntheticCleanup=()=>{clearInterval(draw);osc.stop();void audio.close()};return stream;
}
function privateHostAccess(){return parsePublicRoomRoute(location.search||'',location.hash).kind==='none'?new URLSearchParams(location.hash.slice(1)).get('host')||'':''}
let uiBusy=false, welcomeLocationPending=false;
async function clearOwnedRoomCopies(id:string,key:string){
 const results=await Promise.allSettled([
  clips.deleteStorage(id,key),
  (async()=>{const audio=await openAudioArchiveStore();try{await audio.deleteRoomAndAdvanceTombstone({roomId:id,sourceKey:key});}finally{await audio.close();}})(),
  (async()=>{const journal=await openPruningJournal(id);try{await journal.clear();}finally{journal.close();}})(),
  forgetOwnerRoom(id)
 ]);
 if(results.some(result=>result.status==='rejected'))throw Error('Could not clear the room’s local copies.');
}
const refreshPageHome=pageHome({
 create:()=>{const name=requireRoomName('page-name');if(!name)return;cancelRecovery();const listing=newListing('page');void ui(async()=>enterOwnerPage(await createPageOwner(name),listing),true);},
 open:id=>{cancelRecovery();void ui(()=>enterOwnerPage(id),true);},
 attach:(invitation,startup)=>{cancelRecovery();
  if(roomDevices?.open(invitation,!!startup))return;
  void ui(async()=>{
  const url=new URL(invitation);
  if(!isCompleteInvitation(url.hash)||!parseShortPageLink(url.hash)&&new URLSearchParams(url.hash.slice(1)).get('page')!=='1')throw Error('Paste the private invitation from a lasting page.');
  await joinInvitation(url.href,true);
  if(!currentPageConnection()||role!=='viewer')throw Error('Could not keep this room in the app.');
  await rememberKeeperAttachment({role:'viewer',invitation:url.href});
  message('This app will open the room again each time it starts.');
 },true);},
 remove:(id,name,retry)=>{
  if(role||uiBusy||leaving){message('Leave the room before deleting it.');return}
  if(!retry&&!confirm(`Delete “${name}”? Its links stop working, the room closes, and its posts and files are cleared on this device. Friends keep any copies they saved. This cannot be undone.`))return;
  cancelRecovery();
  void ui(async()=>{
   try{await deleteOwnerPage(id,{controlOrigin},clearOwnedRoomCopies);message(`“${name}” is deleted.`);}
   finally{homeDirectory.navigate();}
  },true);
 },
 userBusy:()=>uiBusy||!!role||leaving,notice:text=>message(text)
});
function updateWelcomeControls(){
 showKeeperRelease(document.getElementById('keeper-download'),keeperRelease,{desktop:keeperShell()&&!androidShell(),android:androidShellVersion()});
 const canHost=!!config&&(config.testMode||config.publicCreation===true||(parsePublicRoomRoute(location.search||'',location.hash).kind==='none'&&!!new URLSearchParams(location.hash.slice(1)).get('host')));
 sampleRoom?.hosting(canHost);
 sampleRoom?.refresh();
 if(config?.persistentPages===1&&!role)void roomDevices?.refreshHome();
 void refreshPageHome(config?.persistentPages===1,canHost,!role&&!location.hash&&!location.search&&!parseInvitationLink(location.hash)&&!isCompleteInvitation(location.hash)&&!parseDirectRoomLink(location.hash));
 $('host-start-controls').classList.remove('hidden');
 $<HTMLButtonElement>('share-create').disabled=uiBusy||!canHost||!possibleSources().length;$<HTMLButtonElement>('share-create').hidden=!possibleSources().length;
 {const menu=document.getElementById('entry-source') as HTMLSelectElement|null;if(menu)menu.disabled=uiBusy||!canHost;}
 $('private-host-guidance').classList.toggle('hidden',canHost);(document.querySelectorAll?.<HTMLButtonElement>('[data-start-tab]')??[]).forEach(button=>{button.disabled=$<HTMLButtonElement>('share-create').disabled});
 for(const id of ['start','start-chat'])$<HTMLButtonElement>(id).disabled=uiBusy||!canHost;
 $<HTMLButtonElement>('join').disabled=uiBusy||!config;
}
function syncWelcomeLocation(){
 if(!config||uiBusy||role||leaving){welcomeLocationPending=true;return}
 welcomeLocationPending=false;updateWelcomeControls();
 if(roomDevices?.open(location.href)||roomDevices?.restore())return;
 if(location.pathname==='/'&&!location.search&&invitationPage.open(location.hash))return;
 if(checkPastedOnStartup){
  checkPastedOnStartup=false;
  const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
  const href=pastedEntry.take(!location.search&&!location.hash,navigation?.type);
  if(href)try{
   const link=roomEntryUrl(href,location.origin);
   if(isCompleteInvitation(link.hash)||parseDirectRoomLink(link.hash)){openInvitation(link.href);return;}
  }catch{/* A stale or damaged receipt leaves the visitor on Home. */}
 }
 void offerOwnerReturn();
 if(parsePublicRoomRoute(location.search||'',location.hash).kind!=='none'){unifiedEntry.board();return;}
 const params=new URLSearchParams(location.hash.slice(1));
 document.body?.classList?.toggle('legacy-room',params.get('legacy')==='1');
 if(params.has('share')){if(parseDirectRoomLink(location.hash)){openInvitation(location.href);return}message('This room link is invalid.',true);return}
 if(params.has('join')||parseShortPageLink(location.hash)){$<HTMLInputElement>('invite-input').value=location.href;if(inviteEntry.take(location.href,location.hash)){openInvitation(location.href);return}message('Your room link is ready. Press Join and watch.')}
}
// Invitation entry (ADR-042): a complete invitation opens its room straight away,
// once per link. Sound needs a gesture, so the room opens muted unless the
// viewer pressed Try again; the stream's Enable sound control turns it on.
const inviteEntry=createInviteEntry();
const pastedEntry=pastedInviteEntry(()=>sessionStorage);
let checkPastedOnStartup=true;
let inviteEntryAttempt=0;
// A pasted invitation is not necessarily the page URL; retain it only for this attempt.
let invitationBeingOpened='';
const inviteEntryView=createInviteEntryView($('tune-in'),()=>{
 inviteEntryAttempt++;invitationBeingOpened='';cancelRecovery();viewerSessionKey='';setTuneIn('off');
 void leave().catch(failure);message('Joining cancelled. You can open another invitation.');
});
function setTuneIn(state:'off'|'joining'|'failed'){
 directorScroll.write(()=>writeTuneIn(state));
}
function writeTuneIn(state:'off'|'joining'|'failed'){
 if(state==='off')invitationBeingOpened='';
 $('tune-in-tab').textContent=state==='failed'?'Invitation':'Watch room';$('tune-in-retry-actions').hidden=state!=='failed';$('tune-in-cancel').hidden=state!=='joining';
 $('tune-in-title').textContent=state==='failed'?'This room didn’t open':'You’re invited to join the room';
 $('tune-in-status-text').textContent=state==='failed'?'Try again, or ask the sender for a new invitation.':'Tuning in to the group…';
 inviteEntryView.set(state,role==='viewer'?(roomProfile===CHAT_ROOM_PROFILE?$('programme-orientation'):$('play')):$('join'));
}
function isUnavailableRoomLink(error:RoomTicketError){
 return error.code==='link-unavailable' || error.code==='invitation-gone' || (error.status===400&&error.message==='Room link unavailable') ||
   (error.status===403&&(error.message==='Invitation unavailable'||error.code==='room-unavailable')) ||
   (error.status===410&&['room-expired','room-sharing-stopped','page-deleted'].includes(error.code??'')) ||
   (error.status===503&&['room-host-away','room-waiting-for-share'].includes(error.code??''));
}
function showEndedRoomHome(code='room-expired',href=''){
 inviteEntryAttempt++; invitationBeingOpened=''; lastInvitation='';
 pastedEntry.clear();
 const canRetry=code==='room-host-away'||code==='room-waiting-for-share';
 history.replaceState(null,'',canRetry&&href?href:location.pathname);
 const notice=$('home-ended-notice');
 notice.textContent=code==='invitation-gone'?invitationCopy.gone:code==='approval-needed'?'The sharer decides who comes in. See the room below.':code==='invitation-used'?'This invitation has been used. Each one lets one person in. Ask the sharer for a new one, or ask to follow them if the room is on Home.':(code==='link-unavailable'||code==='room-unavailable')?'This room link is unavailable.':code==='room-sharing-stopped'?'The host has stopped sharing.':code==='page-deleted'?'This room has been deleted.':code==='room-host-away'?'The host is away. ':code==='room-waiting-for-share'?'Waiting for screen sharing. ':'This room has ended.';
 if(canRetry&&href){
  const retry=document.createElement('button');retry.type='button';retry.className='secondary';
  retry.textContent='Try this room again';retry.onclick=()=>openInvitation(href);notice.append(retry);
 }
 homeBrowser.finish(); setTuneIn('off'); roomShell.home(); unifiedEntry.board();
 $<HTMLInputElement>('invite-input').value=''; $('home-ended-notice').hidden=false;
 homeDirectory.navigate(); $('home-ended-notice').focus({preventScroll:true});
}
function openInvitation(href:string){
 if(uiBusy)return;
 invitationBeingOpened=href;
 const pastedAt=!location.hash&&!location.search?location.href:undefined;
 const attempt=++inviteEntryAttempt;
 setTuneIn('joining');cancelRecovery();
 void ui(async()=>{
  try{await joinInvitation(href,selectedForwarding())}
  catch(error){
   if(attempt===inviteEntryAttempt&&error instanceof RoomTicketError&&(error.code==='approval-needed'||error.code==='invitation-used'||isUnavailableRoomLink(error))){
    showEndedRoomHome(error.code??'link-unavailable',href);return;
   }
   if(attempt===inviteEntryAttempt)setTuneIn(error instanceof DOMException&&error.name==='AbortError'?'off':'failed');
   throw error;
  }
  if(attempt!==inviteEntryAttempt)return;
  if(role==='viewer'&&pastedAt===location.href)pastedEntry.remember(roomEntryUrl(href,location.origin).href);
  setTuneIn(role?'off':'failed');
 }).then(()=>{
  const reason=$('message').textContent?.trim();
  if(attempt!==inviteEntryAttempt||inviteEntryView.state!=='failed'||role||!reason)return;
  const explanation=reason==='Control request rejected'?'The room may have ended, or this invitation may no longer be valid.':reason+(/[.!?]$/.test(reason)?'':'.');
  $('tune-in-status-text').textContent=reason.startsWith('This room is full.')?reason:explanation+
   (parseDirectRoomLink(new URL(href).hash)?' Try again, or ask the sender for a current room link.':' Try again, or ask the sender for a new invitation.');
 });
}
$('tune-in-retry').onclick=()=>{const href=invitationBeingOpened;if(!href||!(isCompleteInvitation(new URL(href).hash)||parseDirectRoomLink(new URL(href).hash)))return;openInvitation(href)};
// Membership and connected peer links, not a claim about route type or delivery.
// Only the main room's peer connections feed this status. Separate sound lanes
// keep their own readiness and error handling.
function roomPeerPathReady(id:string){
 return peerStates.get(id)==='connected'||chatReady.has(id);
}
function renderRoomPeerLabel(connected=[...peerStates.values()].filter(s=>s==='connected').length){
 for(const id of waitingForPeerPath){
  if(!peers.has(id)||roomPeerPathReady(id))waitingForPeerPath.delete(id);
 }
 const label=swarmLabel({connected,participants:peers.size+1,missedOption:waitingForPeerPath.size>0});
 if($('swarm-label').textContent!==label)$('swarm-label').textContent=label;
}
function outgoingSignalFailure(text:string,detail?:SignalQueueErrorDetail){
 if(roomProfile!==CHAT_ROOM_PROFILE||detail?.kind!=='candidate-drop'||!detail.to){
  failure(Error(text));return;
 }
 const id=detail.to;
 if(!peers.has(id))return;
 skippedConnectionOptions=Math.min(Number.MAX_SAFE_INTEGER,skippedConnectionOptions+1);
 if(!roomPeerPathReady(id)&&!waitingForPeerPath.has(id)){
  waitingForPeerPath.add(id);
  renderRoomPeerLabel();
 }
}
function renderBroadcast(connected:number){
 const swarm=$('swarm');swarm.classList.toggle('hidden',!role||!peersEnabled||ws?.readyState!==WebSocket.OPEN||roomProfile!==CHAT_ROOM_PROFILE);
 const dots=$('swarm-dots'),others=Math.min(12,peers.size),linked=Math.min(others,connected);
 while(dots.childElementCount>others)dots.lastElementChild?.remove();
 while(dots.childElementCount<others)dots.append(document.createElement('i'));
 [...dots.children].forEach((dot,i)=>{(dot as HTMLElement).dataset.linked=String(i<linked)});
 renderRoomPeerLabel(connected);
 renderBroadcastSound();
}
function renderBroadcastSound(){
 const state=programme.state,status=activeViewer()?.status();
 const clipPlaying=state.selection?.kind==='video'&&videoPlayingEvidence?.token===state.selection.token&&videoPlayingEvidence.src===clipVideo.src&&clipVideo.readyState>=3&&!clipVideo.paused&&!clipVideo.ended&&programmeSoundEnabled()&&clipSoundEvidence.playing;
 const sound=state.intent!=='paused'&&!state.soundError&&state.owner==='video'&&clipPlaying?'clip':state.intent!=='paused'&&!state.soundError&&state.owner==='live'&&status?.sourceState==='running'&&!status.stalled&&(modernAudio?modernAudio.playing():(activeAudio()===alternateLiveAudio?alternateLiveSoundEvidence.playing:liveSoundEvidence.playing))?'live':state.intent!=='paused'&&state.owner==='audio'&&earlierSoundEvidence.playing?'earlier':'none';
 const panel=$('programme-orientation');if(panel&&panel.dataset.sound!==sound)panel.dataset.sound=sound;
}
window.addEventListener('hashchange',()=>{pastedEntry.clear();syncWelcomeLocation()});
window.addEventListener('popstate',()=>{pastedEntry.clear();if(!role)void offerOwnerReturn()});
async function ui(action:()=>Promise<unknown>,homeCreate=false){if(uiBusy)return;uiBusy=true;
 const homeError=$('home-create-error');homeError.textContent='';homeError.classList.add('hidden');
 const setting=$<HTMLSelectElement>('picture-preset');if(setting)setting.disabled=true;message('');$('cancel-action').classList.remove('hidden');for(const id of ['start','start-chat','share-create','join'])$<HTMLButtonElement>(id).disabled=true;try{await action()}catch(error){if(error instanceof CaptureEndedError)message(error.message);else if(!(error instanceof DOMException&&error.name==='AbortError')){
  if(homeCreate&&!role){
   lastError=error instanceof Error?error.message:'Could not start sharing.';
   homeError.classList.remove('hidden');homeError.textContent=lastError;
  }else failure(error);
 }}finally{directorScroll.write(()=>{uiBusy=false;if(setting)setting.disabled=role==='host';$('cancel-action').classList.add('hidden');updateWelcomeControls();inviteEntryView.restoreFocus()});if(welcomeLocationPending)syncWelcomeLocation()}}
$('start').onclick=()=>{cancelRecovery();void ui(async()=>{if(typeof navigator.mediaDevices?.getDisplayMedia!=='function')throw Error('Screen sharing is unavailable here. Use a computer with an up-to-date regular browser to start the cast.');const picture=picturePreset($<HTMLSelectElement>('picture-preset')?.value);const soundPriority=$<HTMLInputElement>('independent-audio')?.checked===true;const request=++captureRequest;const generation=session;const returned=await navigator.mediaDevices.getDisplayMedia(displayCaptureOptions(30));const stream=selectCaptureTracks(returned),releaseCapture=ownCaptureTracks(returned);const profile=(soundPriority&&stream.getAudioTracks().length>0)?INDEPENDENT_AUDIO_PROFILE:undefined;if(request!==captureRequest||generation!==session){releaseCapture();return}try{await leave(false,true);await beginPublishing(stream,returned,releaseCapture,profile,picture)}catch(error){releaseCapture();throw error}})};
function createRoomSharing(kind:CaptureKind){const name=requireRoomName('entry-room-name');if(!name||!homepageSourceNote.check())return;cancelRecovery();void ui(async()=>{
 if(kind==='camera'&&!cameraPossible())throw Error('This browser cannot share a camera. You can still start a room and chat on this device.');
 if(kind==='file'&&!filePossible())throw Error('This browser cannot play a video file to the room. You can still start a room and chat on this device.');
 if(kind==='display'&&!displayPossible())throw Error('To share a tab, use Chrome or Edge on a computer. You can still start a room and chat on this device.');
 const request=++captureRequest,generation=session,sourceNote=$<HTMLInputElement>('homepage-source-note').value,listing=newListing('entry');
 const current=()=>request===captureRequest&&generation===session;
 const create=()=>startChatRoom(name,listing);
 const attach=(stream:MediaStream)=>{
  homepageCapture=stream;
  try{
   $<HTMLInputElement>('moments-source-note').value=sourceNote;
   startRoomMoments(sourceNote,kind);
   if(homepageCapture)throw Error(`The room is ready. Choose ${kind==='camera'?'Share a camera':kind==='file'?'Share a video file':'Share screen and sound'} in your room to start sharing.`);
  }finally{homepageCapture=undefined;}
 };
 if(kind==='file'){
  let fileSession:number|undefined;
  try{
   const stream=await fileShare.choose(async()=>{
    if(!current())throw new DOMException('Room creation cancelled','AbortError');
    await create();
    fileSession=session;
   });
   if(session!==fileSession||!matchCurrent())throw new DOMException('Room closed','AbortError');
   captureRequestStarts.set(stream,performance.now());
   attach(stream);
  }catch(error){fileShare.release();throw error;}
 }else{
  await shareTabAndCreateRoom({choose:()=>chooseTimedMomentsCapture(kind),current,create,attach});
 }
 },true);}
$('share-create').onclick=()=>createRoomSharing(chosenSource('entry-source'));
$('start-chat').onclick=()=>{const name=requireRoomName('entry-room-name');if(!name)return;cancelRecovery();const listing=newListing('entry');void ui(()=>startChatRoom(name,listing),true)};
$('join').onclick=()=>{
 cancelRecovery();
 const href=$<HTMLInputElement>('invite-input').value;
 if(roomDevices?.open(href)){$<HTMLInputElement>('invite-input').value='';return;}
 let pasted:URL|undefined;
 try{pasted=new URL(href)}catch{/* joinInvitation reports an invalid URL. */}
 if(pasted&&parseInvitationLink(pasted.hash)){
  try{
   const link=roomEntryUrl(href,location.origin);
   if(link.pathname!=='/'||link.search)throw Error('This planned room invitation is unavailable.');
   invitationPage.open(link.hash);
  }catch(error){failure(error)}
  return;
 }
 if(pasted&&(isCompleteInvitation(pasted.hash)||parseDirectRoomLink(pasted.hash))){openInvitation(href);return}
 setTuneIn('off');
 void ui(()=>joinInvitation(href,selectedForwarding()));
};
$('copy').onclick=()=>void sendRoomInvitation(false);
$('stop').onclick=()=>{cancelRecovery();void ui(stopPublishing)};
$('chat-retry-posts').onclick=()=>{if(role&&roomProfile===CHAT_ROOM_PROFILE){const ready=[...chatReady].filter(id=>peers.has(id));feed.retry(selfId,ready);for(const peer of ready)for(const id of memberHistory?.retry(peer)??[])feed.markQueued(peer,id)}};
$('chat-send').onclick=()=>{
 const input=$<HTMLInputElement>('chat-text'), text=input.value;
 if(role&&nicknameNeeded())return;
 if(role&&postAttachment.send(text,()=>{
  if(input.value===text){input.value='';durableViewing?.update('draft','');}
  composerNotice('');
 }))return;
 if(!role||!feed.send(person.postingAs(),text,[...chatReady].filter(id=>peers.has(id)),role,chatPanel.replyParent(),selfId)){
  composerNotice('Message not sent. Check the connection and message length, then try again.');return;
 }
 input.value='';showChatRoomLeft();durableViewing?.update('draft','');composerNotice('');chatPanel.clearReply();
 chatPrivacy.posted();
 if(role==='host')programmeListing.observe(text);
};
$('chat-text').addEventListener('keydown',event=>{
 // Enter sends, as in any chat. Not while a phone or language keyboard is still composing a word.
 if(event.key!=='Enter'||event.shiftKey||event.isComposing||$<HTMLButtonElement>('chat-send').disabled)return;
 event.preventDefault();$('chat-send').click();
});
$('leave').onclick=()=>{
 if((leaving&&!hostRestore)||uiBusy||hostLeavePending)return;
 const host=idleHostOwner??storyOwner;
 const leavingRoom=host?.roomId??(role==='host'?roomId:'');
 const leavingToken=host?.token??token;
 const button=$<HTMLButtonElement>('leave');
 button.disabled=true;
 hostLeavePending=!!leavingRoom;
 const leaveRoom=async()=>{
  if(hostRestore)await hostRestore.catch(()=>{});
  const generation=session;
  if(leavingRoom&&currentPageConnection()?.roomId!==leavingRoom&&selfId&&config.roomAwayListing===1){
   try{await hostRoomAccess.withdrawOnLeave({roomId:leavingRoom,hostToken:leavingToken},selfId)}
   catch{throw Error('Could not remove the room from the homepage. Try Leave room again.')}
  }
  if(generation!==session)return;
  if(keptPage?.pendingText()&&!await keptPage.flushPending()){
   if(!confirm('Some chat could not be saved. Leave the room anyway?'))return;
  }
  if(generation!==session)return;
  try{clearDirectViewerSession(sessionStorage)}catch{}
  pastedEntry.clear();
  inviteEntryAttempt++;invitationBeingOpened='';cancelRecovery();viewerSessionKey='';lastInvitation='';
  await Promise.all([leave(false,true),forgetOwnerRoom(leavingRoom)]);
  await offerOwnerReturn();
  homeDirectory.navigate();
 };
 void leaveRoom().catch(error=>{
  hostLeavePending=false;
  if(storyOwner&&moments.active){
   if(!storyConnection.active)storyConnection.start(storyOwner.expiresAt,storyOwner.deadlineMono);
   storyConnection.wake();
  }else if(idleHostOwner)reconnectIdleHost(idleHostOwner);
  if(hostSocketOpen())roomShell.hostRecovery(null);
  failure(error);
 }).finally(()=>{hostLeavePending=false;button.disabled=false});
};
$('cancel-action').onclick=()=>{if(fileShare.state==='choosing')fileShare.release();inviteEntryAttempt++;invitationBeingOpened='';cancelRecovery();viewerSessionKey='';void leave().catch(failure);message('Cancelling the pending action.')};
$('play').onclick=()=>{wantsPlay=true;recoveryIntent=true;if(testAudio)void testAudio.resume();void maybePlay(true)};
$('pause').onclick=()=>{cancelPictureRecovery();wantsPlay=false;recoveryIntent=false;if(independentViewer)independentViewer.pause();else playout?.pause()};
$('owner-return-open').onclick=()=>{void ui(returnToOwnerRoom)};
$('owner-return-forget').onclick=()=>{if(!uiBusy)void forgetOwnerRoom(offeredOwnerRoom)};
$('rejoin').onclick=()=>{cancelRecovery();void ui(()=>joinInvitation(lastInvitation,selectedForwarding(),{rejoin:true}))};
function bindPlayerIntent(){
 const boundPlayer=player,generation=session;
 boundPlayer.addEventListener('pause',()=>{if(!roomProfile&&generation===session&&boundPlayer===player&&!boundPlayer.ended){wantsPlay=false;recoveryIntent=false}});
 boundPlayer.addEventListener('play',()=>{if(!roomProfile&&generation===session&&boundPlayer===player&&!boundPlayer.paused&&!boundPlayer.ended){wantsPlay=true;recoveryIntent=true}});
}
bindPlayerIntent();
$('host-reconnect').onclick=retryHostConnection;
$('room-check-connections').onclick=()=>{
 const panel=$<HTMLDetailsElement>('transfer-dashboard');
 for(let box:HTMLDetailsElement|null=panel;box;box=box.parentElement?.closest('details')??null)box.open=true;
 const summary=panel.querySelector('summary');
 summary?.focus({preventScroll:true});
 summary?.scrollIntoView({block:'center'});
};
window.addEventListener('online',retryHostConnection);
document.addEventListener?.('visibilitychange',()=>{moments.wake();storyConnection.wake();idleHostConnection.wake();retainedAudio?.tick();if(document.visibilityState==='visible'&&config&&!role)void offerOwnerReturn();if(document.visibilityState!=='visible'){cancelPictureRecovery();pictureWatchdog.reset()}});
$('media-quality').addEventListener('change',()=>{try{localStorage.setItem('same-end-media-quality',mediaPreference())}catch{}});
try{const value=localStorage.getItem('same-end-media-quality');if(value&&['auto','less-data','best-picture'].includes(value))$<HTMLSelectElement>('media-quality').value=value}catch{}
try{const saved=localStorage.getItem('same-end-cloud-ladder');if(saved==='yes'||saved==='no')$<HTMLInputElement>('cloud-ladder-enabled').checked=saved==='yes'}catch{}
const entryCloud=$<HTMLInputElement>('entry-cloud');if(entryCloud)entryCloud.checked=$<HTMLInputElement>('cloud-ladder-enabled').checked;
$('cloud-ladder-enabled').addEventListener('change',()=>{try{localStorage.setItem('same-end-cloud-ladder',$<HTMLInputElement>('cloud-ladder-enabled').checked?'yes':'no')}catch{}renditionController.resetSource();if(role==='host')attachRenditionPreparation(()=>role==='host'&&!!ws&&ws.readyState===WebSocket.OPEN)});
window.addEventListener('pageshow', event => {
 if (event.persisted) { cleanUpExpiredClips(); if (!role && controller.signal.aborted) controller=new AbortController(); startupConfig.resume(); }
 transferDashboard?.resume();
 if (storageOptIn && !clips.storageEnabled()) storageController.external('Temporary clip storage unavailable. Clips use memory only.');
});
window.addEventListener('pagehide',()=>{cancelSourceSwitch();keptPage?.stop();if(ws)hostSharing.disconnect(ws);pendingRoomEntry?.abort.abort();programmeStillCapture.stop();programmePictures.clear();dramaScreen.stop();startupConfig.suspend();const durable=durableViewing;idleHostConnection.stop();idleHostOwner=undefined;transferDashboard?.suspend();programme.pause();archiveNetworkClose();const closingOwner=retainedOwner,closingArchive=archiveController;void closingArchive?.close().finally(()=>{if(closingOwner)closingOwner.active=false;if(retainedOwner===closingOwner)retainedOwner=undefined;if(archiveController===closingArchive){archiveController=undefined;archiveScope=undefined;archiveStore=undefined}});if(!closingArchive&&closingOwner)closingOwner.active=false;if(initialRetainedTimer!==undefined){clearTimeout(initialRetainedTimer);initialRetainedTimer=undefined;}retainedSourceChoice?.close();retainedSourceChoice=undefined;sourceChoiceBridge=undefined;void audioSlot.cancel();if(retainedAudio)void retainedAudio.close();retainedAudio=undefined;adaptiveRetainedAudio=undefined;if(modernAudio)void modernAudio.close();modernAudio=undefined;liveAudioRoom?.close();renditionController.detach();localEventProvenance.clear();audioController.detach();audioPlayer.stop();audioAssets.clear();audioStage.clear();pictures.clear();exportPermissions.detach();selectedMediaShare?.authorityChanged();$<HTMLInputElement>('clip-export-opt-in').checked=false;clipReader.clear();clipStillController.detach();stills.clear();programmeStills.clear();matchContextView?.reset();roomMessages.clear();reachNotice.reset();matchRoom.clearLeave();replays.clearLeave();aiRequests.detach();clipCaptionController.detach();clipCaptions.clear();commentaryController.detach();reportDesk.detach();reportRequests.detach();roomQuestions.clear();commentary.clear();speechReadiness.clear();stopTranscript();cancelClipOperation();void durable?.flush().finally(()=>{durable.close();clips.clear()});if(!durable)clips.clear();transcripts.clear();clearClipPlayer();cancelRecovery();viewerSessionKey='';captureRequest++;session++;captureCleanup?.();controller.abort();independentSource?.close();void independentViewer?.close().catch(()=>{});independentEngine?.close();engine?.close();ws?.close();syntheticCleanup?.()});
$('copy-delivery').onclick=async()=>{try{await navigator.clipboard.writeText(healthReport(health));$('copy-delivery-status').textContent='Report copied.'}catch{$('copy-delivery-status').textContent='Copy unavailable. Select the report text to copy it.'}};
setInterval(()=>{if(role==='viewer'&&roomProfile===CHAT_ROOM_PROFILE)adaptiveRetainedAudio?.tick()},200);
function updateRoom() {
 reachNotice.refresh();
 hostSharing.retry();
  programmeEventTick();
  if (role==='host' && roomProfile===CHAT_ROOM_PROFILE && !moments.active) {
    // Encoder teardown can finish after the last capture event.
    const ready=!sourceSwitch&&matchCurrent()&&moments.canStart()&&!clips.busy;
    for(const id of ['capture-reselect','moments-start']){
     const start=document.getElementById(id) as HTMLButtonElement|null;if(start)start.disabled=!ready;
    }
  }
  if (roomProfile === CHAT_ROOM_PROFILE) {
    queueManifestScan();
    syncHostRenditionPressure();
    liveAudioRoom?.tick();
    activeViewer()?.tick();
    pictureBreakAudioViewer?.tick();
    programmePositions.tick();
    clips.tick?.();

    audioAssets.tick();
    stills.tick?.();programmeStills.tick();
    clipCaptions.tick?.();
    pictures.refresh();programmePictures.refresh();
    adaptStreamMedia();
    const state = (matchRoom.score()?.signature || '') + matchRoom.list().map(e => e.signature).join('')
      + replays.list().map(e => e.id).join('');
    if (state !== lastStoryState) { lastStoryState = state; renderTimeline(); }
  }
  if (roomProfile === CHAT_ROOM_PROFILE && clips.list().length !== lastClipCount) renderClips();
  samplePictureWatchdog();
  if (role === 'viewer' && roomProfile !== CHAT_ROOM_PROFILE) sampleDeliveryHealth();
}
setInterval(() => captureHealth.timeRoomUpdate(updateRoom), 1100);
setInterval(()=>{if(role){display();if(wantsPlay&&roomProfile!==CHAT_ROOM_PROFILE)void maybePlay();if(independentViewer){independentViewer.pump();if(config.testMode)enableAudioMeasurement()}else if(latestHead&&!processing){const generation=session;void processMedia().catch(error=>{if(generation===session)failure(error)})}}},1000);
/** A guest who came in on the sharer's invitation becomes their follower (invited-follow.ts). */
const invitedFollow=createInvitedFollow({request:body=>directoryRequest(body),follows,
 seal:async(room,name)=>sealFollow(await personStore.load(),room,name,''),provedOwner,verifyAcceptance:verifyFollowAcceptance,
 nickname:()=>person.nickname(),inRoom:id=>id===roomId&&role==='viewer'});
async function directoryRequest(body?: object,signal=new AbortController().signal){
 const init:RequestInit=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
 if(body&&'action' in body&&body.action==='pair-revoke')init.keepalive=true;
 const path=!body&&config?.roomAwayListing===1?'/api/directory?includeAway=1':'/api/directory';
 const endpoint=body&&'action' in body&&body.action==='cover-publish'?'/api/directory-cover':path;
 const {response,data}=await roomRequest(endpoint,init,signal);
 if(!response.ok)throw Object.assign(Error(data.error||'Rooms unavailable'),{status:response.status,code:data.code});
 return data;
}
function closeRoomSharePanels(){selectedChatShare.close();selectedEditorShare.close();selectedMediaShare?.close()}
const hostRoomAccess=mountHostRoomAccess({document,origin:location.origin,request:directoryRequest,followQuestion:()=>savedFollowQuestion(),undertakingsSupported:()=>config?.roomUndertakings===1,approvalEntry:()=>config?.approvalEntry===1,
 onAccess:(id,unlocked)=>{if(id===roomId&&role==='host')applyRoomAccess({unlocked},true)},ownerProof:async id=>proveOwner(await personStore.load(),id),hostName:()=>person.nickname(),
 coverSupported:()=>config?.directoryCover===1, onCover:(host,state)=>{directoryCoverPublisher.configure(host,state);if(state?.enabled)coverFromCurrentFeed();},onTitle:title=>{if(!isPlaceholderName(title)){setUnifiedRoomName(title);renameOwnRoom(title)}},closeSharePanels:()=>{
 selectedChatShare.close();selectedEditorShare.close();selectedMediaShare?.close();
}});
createFollowQuestionSetting({form:$<HTMLFormElement>('follow-question-form'),field:$<HTMLTextAreaElement>('follow-question'),status:$('follow-question-status'),send:question=>hostRoomAccess.followQuestion(question)});
const homeBrowser = createRoomHome({
 dialog: $<HTMLDialogElement>('room-home-dialog'), directory: $('directory-home-section'), timeline: $('room-timeline'),
 button: $<HTMLButtonElement>('tab-home'), returnButton: $<HTMLButtonElement>('home-return-room'), status: $('home-browse-status'),
 canOpen:()=>!!role,
 onBrowse(){ directorScroll.cancel(); director.veto(); refreshAutomaticAnchoring(); homeDirectory.navigate(); },
 onClose:appTabs.sync,
 onReturn(){ refreshAutomaticAnchoring(); },
 cancelEntry:()=>cancelPendingRoomEntry(), committing:pendingRoomEntryCommitting,
});
/** The owner sees on the room itself that someone is waiting; pressing it opens People. */
function showJoinRequests(waiting:number){
 const notice=$<HTMLButtonElement>('room-join-requests');
 notice.hidden=!waiting||role!=='host';
 notice.textContent=joinRequestCopy.asking(waiting);
 appTabs.waiting(role==='host'?waiting:0);
}
$('room-join-requests').onclick=()=>{
 appTabs.select('people',$('room-join-requests'));
 $('join-requests-heading').focus({preventScroll:true});
};
// Invitations to a planned room (ADR-138): the planner's guest lists, and the page a guest's link opens.
const planGuests=createPlanGuests({registerInvitation:follows.registerInvitation,request:directoryRequest,person:()=>personStore.load(),origin:location.origin,
 hostRoom:()=>role==='host'&&!leaving&&token&&currentPageConnection()?.roomId===roomId&&ws?.readyState===WebSocket.OPEN
  ? {roomId,hostToken:token,title:reportRoomName} : undefined});
const guestPanels=createGuestPanels(planGuests,{zone:()=>timeZone.zone(),copy:text=>navigator.clipboard.writeText(text),
 share:typeof navigator.share==='function'?data=>navigator.share(data):undefined,
 download:file=>startShareDownload(file),open:openShareLink,changed:()=>redrawPlans()});
const homePlans=createHomePlans({section:$('directory-plans-section'),list:$('directory-plans'),planner:$('plan-room'),form:$<HTMLFormElement>('plan-form'),
 title:$<HTMLInputElement>('plan-title'),when:$<HTMLInputElement>('plan-when'),zoneNote:$('plan-zone'),status:$('plan-status'),
 onHome:$<HTMLInputElement>('plan-on-home'),submit:$('plan-submit'),note:$('plan-note'),invites:{...planGuests,panel:guestPanels.panel},
 request:directoryRequest,person:()=>personStore.load(),zone:()=>timeZone.zone(),follows,refresh:()=>$('directory-refresh').click?.()});
const invitationPage=createInvitationPage({dialog:$<HTMLDialogElement>('invitation-dialog'),title:$('invitation-title'),when:$('invitation-when'),state:$('invitation-state'),
 enter:$<HTMLButtonElement>('invitation-enter'),calendar:$<HTMLButtonElement>('invitation-calendar'),google:$<HTMLAnchorElement>('invitation-google'),
 form:$<HTMLFormElement>('invitation-form'),name:$<HTMLInputElement>('invitation-name'),yes:$<HTMLButtonElement>('invitation-yes'),no:$<HTMLButtonElement>('invitation-no'),
 status:$('invitation-status'),close:$<HTMLButtonElement>('invitation-close'),request:directoryRequest,zone:()=>timeZone.zone(),nickname:()=>person.nickname(),
 origin:location.origin,download:file=>startShareDownload(file),join:(room,ticket)=>{
  // The address becomes the room's own link, so reloading stays in the room as it does for any invitation.
  const href=shortPageLink(location.origin,room,ticket);history.replaceState(null,'',href);openInvitation(href);
 }});
redrawPlans=()=>{homePlans.redraw();invitationPage.redraw()};
// While this browser hosts a room, the guests of the plan whose time it is are let into it.
const admitPlanGuests=()=>{void planGuests.due().then(plan=>{if(plan)redrawPlans()}).catch(()=>{/* Tried again shortly, and from the plan's card. */})};
(setInterval(admitPlanGuests,30_000) as unknown as {unref?():void}).unref?.();
// Report, About, House rules and the site owner's page (ADR-124).
const reporter=createReporter({dialog:$<HTMLDialogElement>('report-dialog'),heading:$('report-heading'),form:$<HTMLFormElement>('report-form'),reasons:$('report-reasons'),
 note:$<HTMLTextAreaElement>('report-note'),send:$<HTMLButtonElement>('report-send'),close:$<HTMLButtonElement>('report-close'),status:$('moderation-report-status'),request:directoryRequest});
const ownerPage=createOwnerPage({dialog:$<HTMLDialogElement>('owner-dialog'),form:$<HTMLFormElement>('owner-form'),key:$<HTMLInputElement>('owner-key'),status:$('owner-status'),
 body:$('owner-body'),reports:$('owner-reports'),rooms:$('owner-rooms'),keys:$('owner-keys'),close:$<HTMLButtonElement>('owner-close'),request:directoryRequest,
 when:at=>sayWhen(at,timeZone.zone())});
const screenAwake=createScreenAwake({box:$<HTMLInputElement>('stay-awake'),row:$('stay-awake-row'),status:$('stay-awake-status'),
 inRoom:()=>!!currentPageConnection(),offered:!androidShell()});
onPageConnection(page=>{updateAndroidKeeping();void screenAwake.sync();if(page){homePlans.redraw();admitPlanGuests()}});
const roomDevices=mountRoomDevices({
 request:directoryRequest,title:()=>$('unified-room-name')?.textContent??'Room',
 socket:()=>!leaving&&deviceSocket===ws&&ws?.readyState===WebSocket.OPEN&&localSocialPlaybackCurrent()&&navigator.onLine!==false?ws:undefined,
 silent:socket=>{
  if(leaving||socket!==ws||deviceSocket!==socket||!currentPageConnection()?.keeping||socket.readyState!==WebSocket.OPEN)return;
  // Do not wait for a dead path to finish the WebSocket close handshake.
  // A working RTC path may continue until a replacement welcome is accepted.
  if(hasUsablePeer())interruptedRoomSockets.add(socket);
  socket.close(4001,'Room connection timed out');
  if(role==='viewer')scheduleRecovery();
  else if(role==='host'&&!(storyOwner&&moments.active))reconnectIdleHost();
 },
 visitors:()=>[...chatReady].filter(id=>peers.get(id)?.role==='viewer'&&engine?.pageChannelOpen?.(id)),
 probe:(peer,head,id)=>!!keptPage?.probeVisitor(peer,head,id),
 receipt:copy=>keptPage?.receipt(copy),
 peer:id=>chatReady.has(id)&&!!engine?.pageChannelOpen?.(id),permitted:()=>selectedForwarding()&&(keeperShell()||storagePreference.desired),
 allow:()=>{
  const forward=!selectedForwarding(),store=!keeperShell()&&!storagePreference.desired;
  if(!forward&&!store)return true;
  if(!confirm('Turn on '+[...(store?['browser storage']:[]),...(forward?['forwarding']:[])].join(' and ')+' for this browser to keep the room?'))return false;
  if(forward){forwardingControl.checked=true;forwardingControl.dispatchEvent(new Event('change'));}
  if(store&&role){if(storageOptIn.disabled)return false;storageOptIn.checked=true;storageOptIn.dispatchEvent(new Event('change'));}
  else if(store)storagePreference.set(true);
  return selectedForwarding()&&(keeperShell()||storagePreference.desired);
 },
 wakeFailed:screenAwake.failed,measure:()=>keptPage?.copyStatus(),changed:()=>keptPage?.keepChanged(),
 run:work=>{cancelRecovery();void ui(work,true);},
 join:(href,device)=>joinInvitation(href,selectedForwarding(),{device}),owner:id=>enterOwnerPage(id),
 leave:async()=>{cancelRecovery();await leave();},notice:text=>message(text)
});
globalThis.addEventListener?.('same-end-shell-stop',()=>{void leave().catch(failure)});
const sitePages=createSitePages({pages:{explore:$<HTMLDialogElement>('explore-dialog'),about:$<HTMLDialogElement>('about-dialog'),rules:$<HTMLDialogElement>('rules-dialog'),apps:$<HTMLDialogElement>('apps-dialog')},openOwner:()=>ownerPage.open(),
 ownerLink:$('owner-open'),reportRoom:$<HTMLButtonElement>('report-room'),
 inRoom:()=>role&&roomId?{roomId,title:$('unified-room-name')?.textContent?.trim()||''}:undefined,report:room=>reporter.open({kind:'room',...room})});
const postReports=reportPosts($('room-timeline'),post=>reporter.open({kind:'post',post,...(roomId?{roomId}:{}),title:$('unified-room-name')?.textContent?.trim()||''}),()=>!!role&&config?.report===1);
// Tell me (ADR-123): a notification when someone you follow starts a room.
const tellMe=createTellMe({key:()=>config?.pushKey,person:()=>personStore.load(),request:directoryRequest,following:key=>follows.has('following',key),refreshFollowing:()=>follows.load(),
 section:$('tell-me-section'),button:$<HTMLButtonElement>('tell-me'),status:$('tell-me-status')});
const tellFollowers=createTellFollowers({person:()=>personStore.load(),follows,request:directoryRequest,title:()=>$('unified-room-name')?.textContent?.trim()||''});
const homeDirectory = mountRoomDirectory({
 report:room=>reporter.open({kind:'room',...room}),
 plans:homePlans,
 controlOrigin:controlOrigin || location.origin, request:directoryRequest, ready:()=>!!config,
 sendInvitation:(deliver)=>roomInvitations.handoff(deliver,true),
 approvalEntry:()=>config?.approvalEntry===1,
 viewerSessionKey:id=>invitationSession(id),
 requestsChanged:showJoinRequests, nickname:()=>person.nickname(), nicknameUsed:name=>person.chose(name),
 follows, sealFollow:async(room,name,message)=>sealFollow(await personStore.load(),room,name,message),
 openFollow:async(sealed,id)=>openFollowRequest(await personStore.load(),sealed,id),
 followerRooms:createFollowerRooms({person:()=>personStore.load(),follows}),
 tell:{seen:rooms=>tellMe.seen(rooms),collect:(h,active)=>tellFollowers.collect(h,active),announce:(h,active)=>tellFollowers.announce(h,active)},
 signFollowAcceptance:async(id,tokenHash)=>signFollowAcceptance(await personStore.load(),id,tokenHash),
 canAutoJoin:async id=>!await ownerRooms.load(id),
 host:()=>role==='host'&&!leaving&&ws?.readyState===WebSocket.OPEN?{roomId,hostToken:token}:null,
 canBrowse:()=>!role||homeBrowser.open,
 canEnter:()=>!uiBusy&&(!role||role==='viewer'&&homeBrowser.open), browsingFromRoom:()=>homeBrowser.open, resumeOwn:()=>homeBrowser.resume(),
 join:async(invite,title)=>{
  const browsing=homeBrowser.open;
  const target=new URL(invite);
  const id=parseShortPageLink(target.hash)?.roomId??new URLSearchParams(target.hash.slice(1)).get('room');
  if (browsing && id===roomId) { homeBrowser.resume(); return true; }
  if (browsing) $('home-browse-status').textContent='Joining '+(title||'room')+'…';
  let joined=false;
  await ui(async()=>{
   try { await joinInvitation(invite,selectedForwarding()); }
   catch(error) {
    if (!browsing) {
     if (error instanceof RoomTicketError && isUnavailableRoomLink(error)) {
      showEndedRoomHome(error.code??'link-unavailable',invite);return;
     }
     throw error;
    }
    if (error instanceof CommittedRoomSwitchError) {
     homeBrowser.finish();
     history.replaceState(null,'',location.pathname);
     cancelRecovery();
     await leave();
     unifiedEntry.board();
     message(error.message,true);
     homeDirectory.navigate();
     return;
    }
    if(homeBrowser.open) $('home-browse-status').textContent=
     error instanceof RoomTicketError&&error.code==='room-full'?'This room is full. You can return to your room.':
     error instanceof RoomTicketError&&error.code==='room-expired'?'This room has ended. You can return to your room.':
     error instanceof RoomTicketError&&error.code==='invitation-used'?'This invitation has been used. You can return to your room.':
     'Could not join this room. Try again or return to your room.';
    return;
   }
   if (!role || roomId!==id) return;
   if(!authenticatedRoomTitle)setUnifiedRoomName(title&&!isPlaceholderName(title)?title:'');
   if (browsing) {
    homeBrowser.finish();
    pastedEntry.clear();
    history.replaceState(null,'',target.href);
    window.scrollTo(0,0);
    $('unified-room-name').focus({preventScroll:true});
   }
   joined=true;
  });
  return joined;
 }
});
// The transfer panel samples only local read-only counters while it is open.
function readTransferSnapshot():TransferSnapshot{
 const media=activeEngine(),audio=liveAudioRoom,mediaCounters=media?.peekStats?.(),audioInfo=audio?.inspectTransfer(),activity=[...(media?.peekPeers?.()??[]).map(p=>({...p,label:p.channel==='audio'?'Sound lane':'Video/object lane'})),...(audioInfo?.peers??[]).map(p=>({...p,label:'Programme sound'}))];
 const peerActivity=[...peers.keys()].slice(0,8).map((id,i)=>({label:`Person ${i+1}`,state:peerStates.get(id)??'unknown',channels:activity.filter(p=>p.id===id).map(p=>({label:p.label,source:{identity:p.identity,counters:{bytesSent:p.bytesSent,bytesReceived:p.bytesReceived}}}))}));
 const storage=role?clips.storageSummary():undefined;

 const capture=role==='host'?moments.inspect():undefined,retained=retainedAudio?.status(),legacy=retained?undefined:liveAudioViewer?.status(),liveElement=activeAudio(),p=programme.state,element=p.owner==='video'?clipVideo:p.owner==='audio'?clipAudio:liveElement;
 const currentRoom:TransferSnapshot['room']=!role?'not in room':ws?.readyState===WebSocket.OPEN?'connected':ws?.readyState===WebSocket.CONNECTING?'connecting':'disconnected';
 return {now:performance.now(),videoReports:videoReport.lines(),room:currentRoom,skippedConnectionOptions,peerTotal:peers.size,peerConnected:[...peerStates.values()].filter(state=>state==='connected').length,chatReady:chatReady.size,media:{identity:media,counters:mediaCounters},audio:{identity:audio,counters:audioInfo?.counters},peerActivity,queue:{...roomMessages.inspect(),lastFailure:transferQueueFailure},retry:role==='viewer'?{attempts:recoveryAttempts,running:recoveryRunning,pending:recoveryTimer!==undefined}:null,
 recording:capture?{identity:activeRecordingId??null,active:capture.active,picker:capture.picker,track:transcriptSource?(transcriptSource.track?.readyState??'not shared'):null,latestMs:capture.latestMs,publishing:capture.publishing,pending:capture.pending,failure:!!captureAudioFailure}:null,
 publication:audioInfo?{state:audioInfo.state,headAgeMs:audioInfo.headAgeMs,edgeMs:audioInfo.edgeMs,pending:audioInfo.pending,pendingBytes:audioInfo.pendingBytes}:null,
 playback:role?{identity:element.currentSrc?element:null,source:element.currentSrc||null,owner:p.owner??null,intent:p.intent,blocked:p.blocked??null,phase:retained?.playback.phase??legacy?.state??null,receivedEdge:retained?.receiver.ledger.receivedEdge??(legacy?.receivedEdgeMs==null?null:legacy.receivedEdgeMs/1000),position:retained?.playback.sourceCurrentTime??legacy?.sourceCurrentTime??null,currentTime:element.currentSrc&&Number.isFinite(element.currentTime)?element.currentTime:null,paused:element.paused,ended:element.ended,muted:element.muted||element.volume===0,readyState:element.readyState}:null,
 clips:storage?{...storage,storageEnabled:clips.storageEnabled(),truncated:false}:null,soundClips:role?audioAssets.inspectLocal():null,archive:archiveStatus?{readiness:archiveStatus.readiness,gap:archiveStatus.gap,position:archiveStatus.position}:null};
}
const transferPanel=$<HTMLDetailsElement>('transfer-dashboard'),transferOutput=$('transfer-dashboard-values');
if(transferPanel&&transferOutput){transferDashboard=createTransferDashboard({panel:transferPanel,output:transferOutput,document,visible:()=>document.visibilityState==='visible',setTimer:(fn,ms)=>setTimeout(fn,ms),clearTimer:id=>clearTimeout(id),read:readTransferSnapshot});}
const startupConfig=createStartupConfig<Config>({
 request:signal=>fetch(roomRequestUrl('/api/config',controlOrigin),{signal}),
 valid:validConfig,
 status:state=>{
  const guidance=$('startup-guidance'), retry=$<HTMLButtonElement>('startup-retry');
  guidance.classList.toggle('hidden',state==='ready');
  retry.hidden=state!=='failed'&&state!=='invalid';
  if(state==='loading')guidance.textContent='Opening Same End…';
  if(state==='retrying')guidance.textContent='Having trouble connecting. Trying again…';
  if(state==='failed')guidance.textContent='Could not connect to the room service. Check your connection and try again, or try another device.';
  if(state==='invalid')guidance.textContent='The room service could not be prepared. Try again, or contact the room organiser.';
  if(state==='error')guidance.textContent='The room service could not be prepared. Refresh and try again, or try another device.';
 },
 ready:data=>{config=data;showHostedTranscriptionChoice();tellMe.redraw();sitePages.configure(config);peopleLists.render();postReports.refresh();showListingChoices();$('richer-feed-settings').hidden=config.commentary?.richerFeed!==1;if(config.roomAwayListing===1)homeDirectory.navigate();showHostLadderOption();roomDelivery=new RoomDeliveryPolicy(config.deliveryPolicy);syncWelcomeLocation();if(config.testMode){(window as any).sameEndPilotTest={edgeStream:()=>edgeRoom?.snapshot()??null,archiveTerminalSnapshot,archiveRangeSnapshot,archiveRestoreSnapshot,archiveDemandSnapshot:()=>archiveProofDemand?.snapshot()??{jobs:[]},archiveQualificationSnapshot:()=>({readiness:archiveStatus?.readiness??null,gap:archiveStatus?.gap??null,position:archiveStatus?.position??null,firstGap:archiveStatus?.firstGap?{...archiveStatus.firstGap}:null,receiverQueueAtFirstGap:archiveController?.qualificationDiagnostics()??null,demandAtFirstGap:archiveGapDemandCapture?.snapshot()??null}),mediaRecoverySnapshot:testMediaRecoverySnapshot,retainedQualificationSnapshot:()=>{const b=retainedAudio?.status(),l=b?.receiver.ledger,p=b?.playback;return {deadline:b?.playback.deadline??{state:'unknown',deadlineAtMs:null,preparationMs:null,reason:'source'},serviceTiming:b?.receiver.serviceTiming?{durationMs:b.receiver.serviceTiming.durationMs,fetchMs:b.receiver.serviceTiming.fetchMs,appendMs:b.receiver.serviceTiming.appendMs,atMs:b.receiver.serviceTiming.atMs}:null,activeElementId:activeAudio().id,quality:adaptiveRetainedAudio?.qualityStatus()??null,failure:b?.failed??null,failureDiagnostic:b?.failureDiagnostic??null,identity:b?.identity??null,receivePhase:b?.receiver.phase??null,receiveDiagnostics:b?.receiver.diagnostics??null,cursorSeconds:l?.cursor??null,receivedEdgeSeconds:adaptiveRetainedAudio?.programmeReceivedEdge()??l?.receivedEdge??null,activeLedgerEdgeSeconds:l?.receivedEdge??null,playbackPhase:p?.phase??null,native:p?.native??null,positioning:p?.positioning??null,sourceCurrentTime:p?.sourceCurrentTime??null,canConsumeLive:programme.canConsumeLive,programme:programme.state,clips:clips.list().map(c=>({id:c.clipId,durationMs:c.durationMs,position:programmePositions.get('clip',c.clipId)??null}))}},publishFixtureClip,publishFixtureAsset,publishFixtureProgrammeStill,publishFixtureMatch,publishFixtureCommentary,durableStillSnapshot:async(id:string)=>{const store=clips.viewingStore();if(!store)return null;const rows=await store.savedStills();if(clips.viewingStore()!==store)return null;return rows.filter(x=>x.parent.clipId===id).map(x=>({id,variant:x.card.version==='semk2-clip-still/2'?'extra':'primary',sha256:x.card.imageDescriptor.sha256,bytes:x.bytes.length,expiresAtMs:x.card.expiresAtMs,source:x.source??null}))},durableAudioSnapshot:async(id:string)=>{const store=clips.viewingStore();if(!store)return null;const rows=await store.savedAudio();if(clips.viewingStore()!==store)return null;const row=rows.find(x=>x.parent.clipId===id);return row?{id,sha256:row.audio.audioDescriptor.sha256,bytes:row.bytes.length,expiresAtMs:row.parent.expiresAtMs,source:row.source??null}:null},fixtureImageReady:(id:string)=>{const variants=allImages().filter(card=>card.clipId===id).filter(card=>stills.hasLocal(stillId(card))).map(card=>({id:stillId(card),variant:card.version==='semk2-clip-still/2'?'extra':'primary',sha256:card.imageDescriptor.sha256,bytes:card.imageDescriptor.lengthBytes}));return variants.length?{id,sha256:(variants.find(v=>v.variant==='primary')??variants[0]).sha256,variants}:null},fixtureAudioReady:(id:string)=>{const card=allAudio().find(c=>c.clipId===id);const local=audioAssets.hasLocal(id);return card&&local?{id,sha256:card.audioDescriptor.sha256,bytes:card.audioDescriptor.lengthBytes}:null},publishFixtureTranscript:signedFixture.publishTranscript,enableFixtureEditor:()=>{if(!config.testMode||role!=='host'||roomProfile!==CHAT_ROOM_PROFILE)throw Error('Fixture Editor unavailable');fixtureEditor=true;commentaryController.enable(true);reportDesk.enable(true)},publishFixturePosition:signedFixture.publishPosition,durableFeedSnapshot:(id:string)=>clips.durableSnapshot(id),eventProvenance:testEventProvenance,sharedLinkState:()=>({following:followingState(),hidden:document.hidden,policy:roomDelivery.current.liveAudioHealth(performance.now()),directorWaiting:director.waiting,viewer:viewer.debugSnapshot(),videoPeerBytes:viewer.receivedPeerBytes(),screenReading:screenReading.state(),programme:programme.state,audioPlayer:{ownsPlayback:audioPlayer.ownsPlayback,busy:audioPlayer.busy,userPaused:audioPlayer.userPaused,origin:audioPlayer.origin??null},clipRoom:clips.debugSnapshot()}),enableTrace,traceSnapshot,audioState:testProgrammeAudioState,createAndPublish:async(options:{independentAudio?:boolean}={})=>{await leave();const stream=await synthetic();return beginPublishing(stream,stream,ownCaptureTracks(stream),options.independentAudio?INDEPENDENT_AUDIO_PROFILE:undefined)},join:(invite:string,options:{forwarding?:boolean}={})=>joinInvitation(invite,options.forwarding ?? selectedForwarding()),snapshot,storyState:()=>({...moments.stats(),sourceAudioState:transcriptSource?.track?.readyState,captureRecordingId:activeRecordingId??null,captureAudioFailure:captureAudioFailure??null,liveRecordingId:activeViewer()?.status().recordingId??null,liveAudioRecovery:(()=>{const s=activeViewer()?.status();return s?{state:s.state,sourceState:s.sourceState,failureClass:s.failureClass,retryAttempts:s.retryAttempts,retryExhausted:s.retryExhausted,positionExpired:s.positionExpired,joiningLatest:s.joiningLatest}:null})(),roomConnected:ws?.readyState===WebSocket.OPEN,recoveryStatus:{attempts:recoveryAttempts,running:recoveryRunning,timerPending:recoveryTimer!==undefined}}),renewStoryConnection:()=>storyConnection.lost(),resources:()=>{const source=independentSource?.stats(),engine=independentEngine?.stats();return {source:source?{pendingBytes:source.pendingBytes,pendingHeads:source.pendingHeads,pendingObjects:source.pendingObjects,audioObjects:source.audioObjects,muxedObjects:source.muxedObjects}:null,engine:engine?Object.fromEntries(Object.entries(engine).filter(([,value])=>typeof value==='number')):null,viewer:independentViewer?.resourceStats()??null}},leave,pause:()=>{cancelPictureRecovery();wantsPlay=false;if(independentViewer)independentViewer.pause();else playout?.pause()},play:async()=>{wantsPlay=true;await maybePlay(true)},stopPublisher:stopPublishing};}}});
$('startup-retry').onclick=()=>{startupConfig.start();$('startup-guidance').focus()};
startupConfig.start();

// Sharing a post from the owner's browser hands out a separate one-use invitation to the room.
async function makeDirectRoomLink(id:string,signal:AbortSignal=new AbortController().signal,post?:string){
 const generation=session,linkEpoch=hostRoomAccess.linkEpoch(),ownToken=token,ownRole=role;
 const current=()=>generation===session&&linkEpoch===hostRoomAccess.linkEpoch()&&!hostRoomAccess.linkWriting(id)&&roomId===id&&role===ownRole;
 if(!ownRole||!current())throw Error('Room unavailable');
 if(!roomSharingAllowed()||hostRoomAccess.linksDisabled(id))throw Error('Shared room links are disabled by the host');
 const ownerInvite=ownRole==='host'&&config?.approvalEntry===1;
 const {response,data}=await roomRequest('/api/directory',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  action:ownerInvite?'invite-create':'direct-create',roomId:id,...(ownerInvite?{post:true}:{}),
  ...(ownRole==='host'?{hostToken:ownToken}:{token:ownToken,...(viewerSessionKey?{viewerSessionKey}:{})})
 })},signal);
 if(!current()||!roomSharingAllowed())throw Error('Room unavailable');
 if(!response.ok)throw Object.assign(Error(data.error||'Room unavailable'),{code:data.code});
 const target=ownerInvite?undefined:post;
 if(currentPageConnection()?.roomId===id){
  const key=sourceKey,reference=target?await savedReferenceForLive(id,target):undefined;
  signal.throwIfAborted();
  if(!current()||!roomSharingAllowed()||currentPageConnection()?.roomId!==id||sourceKey!==key)throw Error('The selected page changed.');
  return shortPageLink(location.origin,id,data.token,reference);
 }
 return directRoomLink(location.origin,id,data.token,target);
}
function updateUnifiedInvite(){
 const section=document.getElementById('unified-invite');if(!section)return;
 section.hidden=!(role==='host'&&!!lastInvitation||role==='viewer'&&!!roomId&&roomSharingAllowed());
 const legacy=document.getElementById('legacy-invite-label');if(legacy)legacy.hidden=config?.approvalEntry===1;
 // Only the host's one-use invitations are for a named person.
 const named=document.getElementById('unified-invite-name-label');if(named)named.hidden=!(role==='host'&&config?.approvalEntry===1);
}
function unifiedInviteStatus(text:string){const el=document.getElementById('unified-invite-status');if(el)el.textContent=text}
function clearManualRoomLink(){
 const label=document.getElementById('room-link-manual-label'),input=document.getElementById('room-link-manual') as HTMLInputElement|null;
 if(label)label.hidden=true;
 if(input)input.value='';
 unifiedInviteStatus('');
}
function showManualRoomLink(href:string,text:string){
 const label=document.getElementById('room-link-manual-label'),input=document.getElementById('room-link-manual') as HTMLInputElement|null;
 if(!label||!input){unifiedInviteStatus('Could not copy. Try again.');return}
 label.hidden=false;input.value=href;input.focus();input.select();input.setSelectionRange(0,href.length);
 unifiedInviteStatus(text);
}
const roomInvitations=createRoomInvitations({
 current:()=>role&&roomId?{generation:session,id:roomId,role,oneUse:config?.approvalEntry===1}:undefined,
 newOwnerToken:async room=>{
  const data=await directoryRequest({action:'invite-create',roomId:room.id,hostToken:token},controller.signal);
  return typeof data?.token==='string'?data.token:'';
 },
 memberLink:room=>makeDirectRoomLink(room.id,controller.signal),
 renderStandby:href=>{
  const field=document.getElementById('invite-output') as HTMLInputElement|null;if(field)field.value=href;
 },
 // The name the host typed for whoever this invitation is for goes with it, and the field is cleared for the next one.
 handedOver:(link,room,fromRoomControls)=>{
  const field=fromRoomControls?document.getElementById('unified-invite-name') as HTMLInputElement|null:null;
  const name=cleanNickname(field?.value);
  if(field)field.value='';
  let invitation='';
  try{invitation=new URLSearchParams(new URL(link).hash.slice(1)).get('join')??'';}catch{/* No token to name. */}
  if(!invitation||room.role!=='host')return;
  // Keep the browser gesture for Share. Only a digest and the label enter the local follow store.
  void ticketHash(invitation).then(hash=>follows.registerInvitation(room.id,hash,name)).catch(()=>false).then(saved=>{
   if(!saved&&room.generation===session)unifiedInviteStatus('This invitation allows entry, but this browser could not save the automatic follow.');
  });
 },
 busy:busy=>{
  for(const id of ['unified-invite-copy','unified-invite-share','copy']){
   const button=document.getElementById(id) as HTMLButtonElement|null;if(button)button.disabled=busy;
  }
 }
});
followerRemoval=createFollowerRemovalSync({
 storage:()=>{try{return localStorage}catch{return null}},
 room:()=>role==='host'&&!leaving&&ws?.readyState===WebSocket.OPEN?roomId:undefined,
 publish:()=>homeDirectory.publishCurrentHost(),
 changed:(pending,confirmed)=>{const status=$('follower-removal-status'),retry=$<HTMLButtonElement>('follower-removal-retry');
  status.textContent=pending?'Removal saved on this device. Some kept rooms may still let this person in until the update reaches them. Reopen each room to update it.':confirmed?'This room’s follower list is updated. Other kept rooms update when you reopen them.':'';
  status.hidden=!pending&&!confirmed;retry.hidden=!pending;}
});
$('follower-removal-retry').onclick=()=>void followerRemoval?.flush();
window.addEventListener('online',()=>void followerRemoval?.flush());
setInterval(()=>void followerRemoval?.flush(),10000);
function offerHostInvitation(template:string,unused:boolean){
 lastInvitation=template;
 roomInvitations.open(template,unused);
 if(config?.approvalEntry===1){void homeDirectory.publishCurrentHost();void followerRemoval?.flush()}
 updateUnifiedInvite();
}
async function sendRoomInvitation(useShareSheet:boolean) {
 const hosting=role==='host'&&config?.approvalEntry===1,member=role==='viewer'&&config?.approvalEntry===1;
 const native=useShareSheet&&typeof navigator.share==='function';
 const generation=session;
 clearManualRoomLink();
 try{
  const result=await roomInvitations.handoff(async(link,current)=>{
   if(native){
    try{
     await navigator.share({title:'Join my room',url:link});
     if(current())unifiedInviteStatus(hosting?'That invitation lets one person in. Share again for the next person.':'');
    }catch(error){
     if(current()&&!(error instanceof Error&&error.name==='AbortError'))
      showManualRoomLink(link,'Could not open sharing. The room link is selected for you to copy.');
    }
    return;
   }
   try{
    if(typeof navigator.clipboard?.writeText!=='function')throw Error('Clipboard unavailable');
    await navigator.clipboard.writeText(link);
    if(current())unifiedInviteStatus(hosting?'Invitation copied. It lets one person in. Copy again for the next person.':member?'Room link copied. Whoever opens it asks the sharer for approval.':'Room link copied.');
   }catch{
    if(current())showManualRoomLink(link,hosting?'Copy unavailable. This invitation is selected for you to copy. It lets one person in.':'Copy unavailable. The room link is selected for you to copy.');
   }
  },hosting&&native,true);
  if(generation!==session)return;
  if(result==='ready')unifiedInviteStatus('Invitation ready. Press Share room again.');
  else if(result==='unavailable')unifiedInviteStatus('Could not make a room link. Check your connection and try again.');
 }catch(error){
  if(generation!==session)return;
  unifiedInviteStatus(error instanceof Error&&error.message==='Shared room links are disabled by the host'
   ? 'The host has turned off member links. Ask the host for an invitation.'
   : roomInvitationLimit(error)??'Could not prepare a room link. Try again.');
 }
}
document.getElementById('unified-invite-copy')?.addEventListener?.('click',()=>{void sendRoomInvitation(false)});
document.getElementById('unified-invite-share')?.addEventListener?.('click',()=>{void sendRoomInvitation(true)});
(document.querySelectorAll?.<HTMLButtonElement>('[data-start-tab]')??[]).forEach(button=>button.addEventListener?.('click',()=>{const target=$<HTMLButtonElement>('share-create');if(!target.disabled)target.click()}));

const memberPostAvailability=(entry:Parameters<typeof feed.replayState>[0])=>{if(feed.isSigned(entry)){if(entry.author!==selfId)return 'identity';const ref=ownShareReference(entry);return ref&&memberHistory?.has(ref)?'eligible':'older'}return feed.replayState(entry,selfId)};
const selectedChatShare=createSelectedChatShare({current:entry=>!!role&&feed.entries.includes(entry)&&entry.own,roomId:()=>roomId,availability:memberPostAvailability,link:(id,entry)=>{const state=memberPostAvailability(entry);const post=state==='older'||state==='identity'?undefined:ownShareReference(entry);if(post)memberHistory?.pin(post,true);return makeDirectRoomLink(id,undefined,post)}});
timelineView.setTextReplayNotice(entry=>{const state=memberPostAvailability(entry);return state==='identity'?'Your connection identity changed. This post cannot be replayed to new participants; copy its text and post again.':state==='older'?'This post is no longer retained for catch-up. Copy its text and post again to offer it.':''});
function programmePhotoCurrent(card:ProgrammeStillCard){
 return !!role&&roomProfile===CHAT_ROOM_PROFILE&&ws?.readyState===WebSocket.OPEN&&
  card.roomId===roomId&&card.sourceKey===sourceKey&&programmeStills.object(card.stillId)===card&&
  !hostRoomAccess.linksDisabled(roomId)&&!hostRoomAccess.linkWriting(roomId);
}
const programmePhotoSelection=createProgrammePhotoSelection({
 current:programmePhotoCurrent,picture:programmePictures.get,
 epoch:()=>String(session)+':'+hostRoomAccess.linkEpoch(),
 link:(card,signal)=>makeDirectRoomLink(card.roomId,signal,programmeStillShareReference(card)),
});
timelineView.setProgrammeStills({picture:programmePictures.get,request:programmePictures.request,
 share:{allowed:card=>roomSharingAllowed()&&(!!keptPage?.pictureShare?.canOpen('photo:'+card.stillId)||programmePhotoSelection.allowed(card)),
   open:card=>{
     if(!roomSharingAllowed())return;
     if(!keptPage?.pictureShare?.open('photo:'+card.stillId))selectedMediaShare?.open(card,'image',card.stillId);
   }},
 state:programmePictures.state,rejectPicture:programmePictures.rejectPicture});
timelineView.setShareOwn(entry=>{if(roomSharingAllowed())selectedChatShare.open(entry)});
// The sharer may share one of the Editor's standing posts. The link names the signed post, so a newcomer is taken to it.
const editorShareCurrent=(entry:CommentaryEntry)=>canCorrectCommentary(entry)&&
 commentary.list().includes(entry)&&commentaryPublishable(entry,commentary.proofState(entry),true);
const selectedEditorShare=createSelectedEditorShare({current:editorShareCurrent,roomId:()=>roomId,link:(id,entry)=>makeDirectRoomLink(id,undefined,editorPostReference(entry))});
timelineView.setShareEditor({allowed:entry=>roomSharingAllowed()&&editorShareCurrent(entry),open:entry=>{if(roomSharingAllowed())selectedEditorShare.open(entry)}});

const selectedRepresentations=createSelectedRepresentations({
 room:()=>role?{roomId,sourceKey}:undefined,
 parent:id=>allClips().find(card=>card.clipId===id),

 audio:id=>allAudio().find(asset=>asset.clipId===id),images:allImages,
 videoAvailable:id=>clips.has(id)||clips.available(id)>0,
 smallVideo:parent=>{
  const owner=clipOwner(parent.clipId);
  if(owner?.card!==parent)return;
  const envelope=clips.rendition(parent.clipId);
  if(envelope&&clipAssetOwner(envelope.child.clipId)?.card===parent)return envelope;
 },
 smallVideoLocal:id=>{
  const owner=clipAssetOwner(id);
  return !!owner&&clips.has(id);
 },
 readSmallVideo:downloadVerifiedLocalVideo,
 audioAvailable:id=>audioHas(id)||audioAvailable(id)>0,
 imageAvailable:id=>imageHas(id)||imageAvailable(id)>0,
 readVideo:async(id,signal)=>{const result=await (clips.audioInput(id,signal));return result.parts},
 readAudio:(id,signal)=>audioDownload(id,signal),readImage:(id,signal)=>imageDownload(id,signal),
});
selectedMediaShare=createSelectedMediaShare<SharePost,ShareMedia>({
 list:card=>'stillId' in card?programmePhotoSelection.list(card):selectedRepresentations.list(card),
 current:rep=>'picture' in rep
   ?currentKeptMedia('photo:'+rep.parent.stillId)&&programmePhotoSelection.current(rep)
   :currentKeptMedia('clip:'+rep.parent.clipId)&&
    (rep.kind==='video'||currentKeptMedia(rep.kind+':'+rep.id))&&selectedRepresentations.current(rep),
 authorized:rep=>exportPermissions.canExport(rep.binding),
 request:rep=>{if(!roomSharingAllowed())return false;if(role==='host')return exportPermissions.issueLocal(rep.binding,rep.kind==='video');const source=[...chatReady].find(id=>peers.get(id)?.role==='host');return !!source&&exportPermissions.request(source,rep.binding)},
 read:(rep,signal)=>'picture' in rep?programmePhotoSelection.read(rep,signal):selectedRepresentations.read(rep,signal),
 author:()=>'the room sharer',
 // Offer the Editor's headline and opening when they are still backed by current evidence (ADR-078).
 caption:card=>{if('stillId' in card)return {text:reportingPhotoCaption(card.caption),ai:false};const post=timelineView.editorPostForClip(card.clipId);if(post&&reportingCommentary(post)&&!post.withdrawn&&post.text.trim()&&commentary.proofState(post)!=='stale')return {text:editorShareCaption(post),ai:true,shorten:post.kind!=='correction'};const e=captionFor(card,false);return e?{text:e.text,ai:true}:undefined},
 link:(id,signal,parent)=>'stillId' in parent?programmePhotoSelection.link(parent,signal):makeDirectRoomLink(id,signal,clipShareReference(parent)),
 autoPrepare:true,
 // A video only ever leaves as a file the host sends themselves (ADR-090), so pressing Send video is the consent.
 localConsent:rep=>!roomSharingAllowed()?false:role==='host'?rep.kind==='video'||$<HTMLInputElement>('clip-export-opt-in').checked:undefined,
 linksDisabled:()=>hostRoomAccess.linksDisabled(roomId),
});
timelineView.setShareClip((card,kind,imageId)=>{
 if(!roomSharingAllowed())return;
 if(!currentKeptMedia('clip:'+card.clipId)||kind==='audio'&&!currentKeptMedia('audio:'+card.clipId)||
   kind==='image'&&imageId&&!currentKeptMedia('image:'+imageId))return;
 if(kind==='image'&&imageId&&keptPage?.pictureShare?.open('image:'+imageId))return;
 const manifest=kind==='video'?viewer.selectedVideoManifest(card.clipId):undefined;
 selectedMediaShare?.open(card,kind,imageId,manifest);
});

$<HTMLInputElement>('clip-export-opt-in').onchange=()=>{if($<HTMLInputElement>('clip-export-opt-in').checked)return;const generation=session;void(async()=>{for(let n=0;n<4&&generation===session&&!$<HTMLInputElement>('clip-export-opt-in').checked;n++){if(await exportPermissions.revokeAll())return;await new Promise(resolve=>setTimeout(resolve,500))}})()};

keptPage=mountKeptPage({
 grid:feedGrid,preserveReading:timelineView.layoutMedia,
 controlOrigin,engine:()=>engine,peers:()=>[...chatReady],copyIdentity:()=>edgeRoom?.hasLivePicture()?'':selfId,send:(peer,raw)=>roomMessages.send(peer,raw),
 // Only the authenticated owner token for this page epoch can receive the host role.
 ownerPeer:()=>role==='viewer'&&currentPageConnection()?.roomId===roomId&&currentPageConnection()?.sourceKey===sourceKey&&localSocialPlaybackCurrent()
   ?[...chatReady].find(id=>peers.get(id)?.role==='host'):undefined,
 postLink:(room,ref,signal)=>makeDirectRoomLink(room,signal,ref),shareAllowed:roomSharingAllowed,
 archiveOwnWords:e=>feed.entries.some(row=>row.own&&e.id==='text:'+(row.author||'room')+':'+row.id),
 archiveSharedTarget:()=>archiveSharedTarget,
 receipt:(peer,copy)=>roomDevices?.receipt(peer,copy),
 visitorReply:(peer,head,id)=>roomDevices?.visitorReply(peer,head,id),
 forwarding:selectedForwarding,storage:()=>storagePreference.desired,
 enableStorage:()=>{
   if(!storageOptIn||storageOptIn.disabled)return false;
   storageOptIn.checked=true;
   storageOptIn.dispatchEvent(new Event('change'));
   return storagePreference.desired;
 },
 valid:()=>localSocialPlaybackCurrent(),localKeep:createLocalKeep(),
 holdBackgroundMedia:()=>pictureHoldsAutomatic,
 holdBackgroundVideo:()=>liveHoldsVideo,
 automaticAsset:entry=>{
   if(entry.kind==='clip')return streamVideoAuto.checked&&(!keyMomentsOnly()||currentKeyMomentClips().has(entry.id.slice('clip:'.length)));
   if(entry.kind==='photo'||entry.kind==='image')return feedGrid.autoPictures()&&$<HTMLInputElement>('clip-pictures-auto').checked;
   return true;
 },
 render:renderTimeline,target:key=>timelineView.directorTarget(key),timeline:$('room-timeline'),controls:$('kept-page-controls'),
 capture:()=>({id:screenReadingTrack?.id,name:programmeListing.active()?.title||$<HTMLInputElement>('moments-source-note').value||''}),
 clipText:id=>{const card=clips.list().find(c=>c.clipId===id);const post=timelineView.editorPostForClip(id);
   return post&&!post.withdrawn&&reportingCommentary(post)&&commentary.proofState(post)!=='stale'?[post.headline,post.text].filter(Boolean).join(' '):captionFor(card,false)?.text??card?.caption??'';},
 // A held place goes onto the lasting page at once, so the report keeps that position when it is written (ADR-114).
 isPublished:row=>commentaryPublishable(row.value,commentary.proofState(row.value),true)||reportPlace(row.value)==='waiting',
 isWaiting:row=>row.type==='commentary'&&reportPlace(row.value)==='waiting',
 reportPosition:({value})=>{
   // The first live render runs before the signed entry is written to local storage.
   if(role==='host'&&isReportPlaceholder(value)&&writingPosition(value)===undefined)historyPositions.observe(value,Date.now(),'host');
   return writingPosition(value);
 },
 async read(row,signal){
   if(row.type==='programme-still')return [await programmeStills.download(row.value.stillId,signal)];
   if(row.type==='image')return [await imageDownload(stillId(row.value),signal)];
   if(row.type==='audio')return [await audioDownload(row.value.clipId,signal)];
   if(row.type==='clip')return (await clips.audioInput(row.value.clipId,signal)).parts;
   throw Error('This post has no programme media.');
 },
 sound:player=>{
   if(player&&savedPlaying!==player)programme.pause();
   savedPlaying=player;syncPostPlayback();sharedTabSound.refresh();syncProgrammeOutputMute();
 },muted:()=>edgeAudible||!programmeSoundEnabled()||sharedTabSound.quietRoom,
 archiveAuthorityChanged:()=>{
   roomDevices?.invalidate();
   const video=viewer.selection;
   if(video&&!currentKeptMedia(video.replayId?'replay:'+video.replayId:'clip:'+video.clipId)){
     viewer.request(video.clipId,'skip');programme.pauseVisual();
   }
   const audio=audioPlayer.selection;
   if(audio&&!currentKeptMedia('audio:'+audio.clipId))audioPlayer.stop();
   selectedMediaShare?.authorityChanged();
 },
 composerChanged:renderFeed,asked:waiting=>postAttachment.asks(waiting),answered:answer=>postAttachment.answered(answer),
 liveMedia:id=>{const i=id.indexOf(':'),kind=id.slice(0,i),asset=id.slice(i+1);
   return kind==='clip'?hasPlayableClip(asset):kind==='audio'?audioHas(asset):kind==='image'?imageHas(asset):kind==='photo'?programmeStills.has(asset):true;},

});
timelineView.setKeepOnScreen((key,element)=>keptPage?.keepOnScreen(key,element)??false);
for(const player of [clipVideo,clipAudio,liveAudio,alternateLiveAudio])player.addEventListener('play',()=>{
 // A rejected or background play during a peer read does not cancel the viewer's queued tap.
 if(!player.paused&&savedPlaying)keptPage?.pause();
});
forwardingControl?.addEventListener('change',()=>{updateAndroidKeeping();keptPage?.refresh();roomDevices?.checkNow()});
document.addEventListener('visibilitychange',()=>edgeRoom?.forwardingChanged());
(navigator as Navigator&{connection?:EventTarget}).connection?.addEventListener('change',()=>edgeRoom?.forwardingChanged());
storageOptIn?.addEventListener('change',()=>{keptPage?.preferenceChanged();roomDevices?.checkNow()});
