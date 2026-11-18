# Football score changes in the supporter feed

The room host's existing screen-reading setting can select a football highlight while sharing a tab. Each of two consecutive frames must show the original score. Two subsequent frames must show the same team increasing its total by one. The team labels, order of score and clock, picture edge, recording and plausible progression of the football clock must agree. The viewer sees both readings as text on the selected clip. Pressing Play starts the recording. A replay within the programme may show a historical scoreboard.

## Source and recording

The reader checks two bands of the same frame for conflicting scoreboards, replays and statistical graphics. A pale score ribbon can have a separate light-on-dark clock beside it. A small neighbouring field is read locally, with one additional pass for slanted digits when the initial reading is inconclusive. The score and time must come from visible pixels. Four-reading corroboration happens on the sharing laptop. Provider access is optional for this selection.

When a football scoreboard appears, the next check can start after three seconds. The wait lengthens with the time the last capture and recognition took. A first qualifying change can request one faster confirmation, at least 1.4 seconds later. If that frame is unreadable, the sequence ends. New reads run serially. Ordinary checking resumes when the scoreboard disappears for a longer period. Switching off screen reading or changing the sport fences pending selections. The detector rejects a capture bracket wider than one second, a result older than five seconds, a gap longer than 16 seconds and a previously confirmed total restored after a regression. Capture-time bounds and the on-screen match clock serve different purposes.

The retained recording must span the final old score and the first observed change. A second reading confirms the change later. Footage is selected around the earlier observation, with a lead-in of up to 12 seconds and a short follow-through. Recognised advertising and recording changes invalidate the affected selections. A timed recorder without a usable history cannot supply this clip. A confirmed change may use one of the four clip slots in ten minutes ahead of routine pictures or sound-triggered candidates. A signed clip that already covers the interval satisfies it. Existing finite media storage, P2P delivery and per-post Play apply. The additional sharer can still publish through the existing pathways. This screen-reading trigger runs at the primary host.

## Operator acceptance

Use the operator check from `apps/family-pilot/checks/score-highlight-browser.mjs` after building the app. It creates two independent browser contexts, captures a generated scoreboard using a live media track, verifies the received signed post, requests the clip and inspects decoded frames before and after the on-screen change. The unchanged-board control must produce zero clips within the initial quiet period. The production check uses fictional pictures only. The local recorded-football variant accepts a private file matched by digest and prohibits a public destination.

The first generated-room run delivered the changing scoreboard, but a concurrent source edit invalidated its final build comparison. The first saved-footage trial expected a clock at every UI observation and stopped early. With the sampling interval still at ten seconds, a later trial sampled the scorer graphic and missed the changed score. The source scoreboard disappeared between the samples. These runs remain recorded as failures.

A separate private check replayed four fixed sampling schedules through the real browser recogniser using one Spain–England change. With a neighbouring clock supported, one of the four schedules signalled the correct 0–0 to 0–1 transition. Three missed it. One unconfirmed frame misread a team code. No wrong transition was selected in those schedules. These are four timings of the same play. The clip and card in an actual receiving room are checked separately.

A private remux preserved the original video pixels at seven times across the 80-second archive excerpt. A receiving-room trial starting at the beginning confirmed both scores on the host, with an unreadable gap on the old-score side. No clip arrived. A detector-only replay produced the right bracket when four consecutive readings were clear. Adding one actual unreadable frame suppressed it. These results measure the same recorded play.

A generated peer-room trace reproduced a recorder race. The reader proposed the interval through 38.861 seconds while the newest sealed fragment still started at 36 seconds. The controller discarded the cue before it entered the queue. It can now wait up to six seconds for a missing tail of at most four seconds when the contiguous recording already spans the lead-in through the old score. Publication rechecks the exact exported interval, source, advertising and current permission. No new footage can stand in for the missing earlier interval.

## Receiving-room evidence

On the fixed bundle, a generated two-peer room delivered a signed 18-second highlight. The receiver fetched its manifest from the other participant. The verified score glyph changed across the 300 frames presented after Play. There was no playback before Play.

The trial beginning at the start of the saved Spain–England excerpt delivered an 18.023-second, 1,162,599-byte signed clip. The viewer had to choose Play. Its browser presented 439 frames and decoded 213,785 audio bytes. No one listened to the speaker during this trial.

The independent editorial reviewer read ESP 0–0 ENG at 44:29 and ESP 0–1 ENG at 44:33 in the received footage. The penalty setup, strike and celebration were visible. The card said “On screen: ESP 0–0 ENG → ESP 0–1 ENG.”

Starting three seconds later missed the same play. Both scores reached the host preview, but the graphic disappeared between qualifying samples. Four fixed offline sampling schedules of this single event separately yielded one correct nomination and three misses. One raw frame misidentified a team code, which did not produce a highlight. This is timing sensitivity for one goal.

The full application suite in the release worktree passed 2,315 tests, with TypeScript and document validation also passing. Trials used independent Mac Chromium contexts. The private match trial used the programme’s original video stream in a local file capture with its audio. None of its pixels or sound were published to the public site. Phone and separate-network checks for this addition remain open.

One older score preview nearly regressed when the broad-band clock and the adjacent field disagreed. A single independently valid team score can still be shown with no clock and no automatic highlight. Across 28 previously labelled real frames, the old and final readers both returned 19 correct scores, withheld all seven negative controls and missed two readable boards. Neither returned an incorrect score. All 16 generated band and context cases also passed.

## Released build

Released and verified at sameend.com, source 2a8c22c0 and GitHub Pages 892d97cb. All 39 public assets matched. The receiving browser on production received one 18-second fictional clip, showed both scores, and presented 350 frames after a single Play. Its manifest request matched the P2P response. The site test used two Chromium contexts on the same Mac.

The exact released bundle also delivered a private 18.028-second Spain–England clip. The receiver presented 439 frames and decoded 211,863 audio bytes. Its samples showed ESP 0–0 ENG at 44:27 and ESP 0–1 ENG at 44:33. The release worktree passed 2,316 tests, TypeScript and the documentation checks. The 82-second unchanged-score control produced zero clips and no playback. Independent review confirmed the clip contained the penalty and the subsequent scoreboard change on the preceding candidate. The measured miss from a different starting phase remains applicable. GitHub's hosted check was unable to start due to the account billing restriction.
