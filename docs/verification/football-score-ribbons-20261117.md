# Reading a football scoreboard in a shared picture

## Qualification on 17 November 2026

The sharer's browser looks for a complete team–score–team ribbon at either edge of the picture. It reads current pixels twice across consecutive samples before offering a score. A recent location can guide the next read for up to 25 seconds on the same capture. It retains no earlier total for that purpose. Conflicting reads, a second score-shaped graphic, a replay label or a relevant statistics graphic can suppress an observation. Source details identify what the scoreboard sentence describes and preserve the order printed on the screen.

The released candidate is the horizontal reader. The experimental stacked and half-time-summary readers have separate evidence and are held. Private football pictures and local OCR text stayed on the Mac during qualification. The existing Editor and its gateway contract were outside this change.

| Picture check | Results |
| --- | --- |
| First mixed-layout candidate | Eight development scores correct. One replay/half-time conflict returned the replay's old score. Only two of six previously unseen stacked pictures were read. |
| Second mixed-layout candidate | The two new replay conflicts were withheld. One of six new stacked pictures was read. |
| First horizontal-only candidate on 28 scheduled positions | 12 of 24 visible scores read. All four absent or ambiguous readings withheld. |
| Revised horizontal reader on those same positions | 20 of 24 visible scores read. Four withheld as required. No wrong scores. This was a development recheck. |
| Frozen new 28-position trial on the same match | **19 of 21 visible scores read, all seven absent or ambiguous scores withheld, zero wrong.** Readings recurred in both scheduled passages. The target was at least 18 of 21 with all negative cases withheld. The fixture SHA-256 was fdbf1e1238a51d87867730d8136b3807c3fcb5867c3e51438e0b8976068a17f7. |
| Prior Spanish examples and generated controls | All 13 labelled examples and all 16 generated controls matched, including separate statistics and replay labels. |

Two fresh visible scores were missed at 620 and 780 seconds in section four. The per-sample operator reports a nonzero exit for any missed label. Those strict receipts were retained alongside the declared coverage result. Median processing time was 983 ms per sampled frame. The slowest was 1,794 ms on this Mac. Neither number measures whole-match battery use.

## Room check

Two isolated Chrome contexts opened a real private local room. The source repeated a saved picture on a native canvas capture track with generated silence. With the reader off there were no OCR requests. After it was enabled, two source samples confirmed the reading. The host used the reading in the composer and pressed Post. The other page displayed “The shared picture showed ESP 0–1 ENG.” Its authenticated member binding and post signature verified. A tampered copy failed verification.

Earlier room attempts timed out while waiting for a reading and while comparing the receiver's author prefix with the message body. The final run checked the message span and the independently signed data. A reviewer read the actual phone-width card. The score fitted and the time shown was its arrival time. The member's sentence did not contain an event time. This check used no external model, physical phone or speaker listening.

## Scope

Browser capture, rendering conditions and scoreboard designs vary. Further evidence is needed on different competitions and sustained physical-device sessions. A capture switch that retains the same track object may not be distinguishable from an ordinary change in the picture. Two clear readings can still be readings of a replay. The tests establish a screen observation, rather than an official current score.

## Production check

PR #413 merged at `84d20528a23f`. GitHub Pages published `c1faaa5d22db` to www.sameend.com. The public manifest and all 39 assets matched the staged bytes. The previous app bundle remained available. The coordinator still matched the package released with PR #409.

Two independent Chrome contexts used the public homepage to create an ordinary unlisted room and join it through its private link. The source supplied a fictional moving canvas and silence at the browser capture boundary. The host enabled screen reading, received two matching samples, put the reading in the composer and pressed Post. The receiver rendered “The shared picture showed HAL 1–0 MAR · clock 34:12.” Verification against the coordinator's member key succeeded and a changed message failed verification.

The first public run delivered the score but the test blocked three requests. Its directory filter omitted the host's read-only invitation review and direct-link status checks. The repeat allowed those reads, kept listing writes blocked, and passed with zero blocked requests, provider calls or transcription downloads. Both owned browser contexts closed. This run used one Mac and a fictional scoreboard. It did not exercise the native share picker, a physical phone or a whole match.
