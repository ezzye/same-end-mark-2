# Keep a playing card visible after reflow — 5 November 2026

Status: scoped candidate checks passed; fresh public qualification follows release.

The public cadence check of revision `a5cbfb3` failed its original strict phone visibility gate. The second video was unmuted and advanced to about 9.94 seconds and 250 frames, but all 99 advancing samples showed its top at approximately −24.98 pixels. Playback success did not make this a passing visibility result. The failed receipt remains retained separately.

The trace showed the owned reveal at a scroll position of 3,088, with the video's top at approximately −0.19 pixels. Content above the same player then shrank by about 25 pixels without another window scroll event. The stage only revealed a new selection key, so later rendering of the same clip did not correct the layout shift.

The correction rechecks the same playing media after a render only while following is enabled, the user is not typing, and the current scroll position equals the last actually observed or owned position. It does not advance that marker on every render: a queued unknown or assistive reader scroll must retain priority. Explicit wheel, touch, keyboard and timeline focus guards are preserved. Paused, ended, oversized and non-finite media cannot trigger repeated automatic correction. Each player has a two-pixel scroll margin; the existing one-pixel rounding tolerance has not been widened.

The new 25-pixel same-card regression failed against the previous stage and passed with this correction. All eighteen stage cases and the complete 1,046-case component aggregate passed, including queued reader/assistive scrolling, typing, gap and fractional-layout cases, paused media and an oversized player in a small viewport. Type checking and the candidate build passed.

The exact generated native cadence gate then passed all eight original checks, including three automatic clips about a minute apart, full visibility in a 375×812 phone-sized viewport and decoded unmuted sound. A separate eight-check reader gate passed, including incoming text preserving the reading position, earlier replay, later video and cleanup. All 1,984 external frozen inputs stayed unchanged; both owned-browser cleanup audits passed. The candidate application bundle was SHA-256 `a5ad734e60b57805cdf3763fd571277f2ac9c80f59d91ce0249defe96b57c591`.

These native regression configurations explicitly opted out of transcription and AI to isolate media/layout behavior. They do not establish physical Android/iPhone behavior, separate networks, the full default transcription workload over a match, longer resource stability, or family enjoyment. The automatic delivery/default-source qualification and retained failures remain recorded in [the automatic delivery record](automatic-delivery-2026-11-05.md). Fresh public checks and provider/package verification remain separate release gates.
