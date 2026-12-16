# A follower arriving late, and a goal before its scoreboard

16 December 2026 · [ADR-144](../decisions/144-background-host-and-score-panels.md). Baseline source `c2c058e64a2238d36b53148e1adc9f3fb6442536`. Checks below use Chrome for Testing 156.0.8078.4 on one Mac unless indicated. The source, room and viewer profiles stay outside the repository.

## Admission

With the owner covered, a signed-in returning follower pressed Join just after a review. These are single runs with separate disposable profiles against the local coordinator, with no media. No unrelated profile saw the room and the two temporary pages were removed each time.

| Stage | Hidden before Join | Time to entry |
| --- | ---: | ---: |
| Published logic, request near a check | 330 s | 9.14 s |
| Published logic, request just after a check | 186 s | 62.75 s |
| Additional clock on the owner | 130 s | 19.13 s |
| Clock plus two bounded receipt checks | 170 s | 11.63 s |
| Same combination after a longer wait | 380 s | 11.65 s |

The earlier result is sensitive to when the request lands. The worker does not unlock a sleeping device. Two physical laptops using an earlier version also took tens of seconds with a quiet owner. Audio, picture and old-post access were checked separately.

## Reading and recording

On seven synthetic light boards, each with three changes and three samples per score, the old decision settled 3 of 21 changes and the additional check settled 21. On nine separately chosen layouts and fonts with five samples per score, the respective results were 18 and 21 out of 27. Two layouts remained unreadable. No accepted totals differed from the drawn totals. Neither sample estimates recall on a real television service.

For a repeatable offline exercise, build the pilot and run `node checks/score-panels-browser.mjs` in the app directory with PILOT_BROWSER set to the Chrome executable. It runs the local recogniser on generated graphics, reports misses, tests 100 score pairs and checks 1,800 wrong single-digit substitutions. Here it accepted all 100 pairs, rejected all substitutions and found 21 of 21 changes with four samples at each state. A separate Node fixture tests missing, ambiguous, competing, replay and disabled inputs.

## Actual footage and separate reviews

The private lab used a previously marked football recording with a finish at 102 s (uncertainty about 0.3 s). There was no hosted speech or commentary. A real tab supplied the picture and sound. The owner was covered and a separate Chrome follower selected a video from the signed card. Each test queued one local recording and used a score update 25 seconds after the goal. No programme material is included here.

* At 18:19 UTC, app `53d9dbdc78e9` saved a 38.08 s clip. Comparing seven source samples at one-second intervals around the finish put it at 12.96 s, with mean frame correlation 0.997. Narrowing the page mid-replay displaced the post and covered part of Talk. This run failed the layout check.
* At 18:28 UTC, app `d3e702f9c4fd` kept the post in view. The finish was 11.64 s into 38.05 s. Five of seven source samples matched above 0.92, including the central frame. The last two were weaker. The viewer displayed moving video and decoded audio. The live picture continued muted, then recovered sound.
* At 18:34 UTC, the combined candidate `adf086f8f21f0287afab0a3e5543cfdd8347264b70e1e957849a9ed9f48f4b26` ran the same film with a generated two-cell score panel over the original graphic. The score changed at 127 s. The finish was 11.60 s into 38.08 s, mean correlation 0.970. Six of seven samples exceeded 0.92, including the finish. The replay reached 37.34 s with 937 frames, five dropped and decoded sound. The 390-pixel layout, second play and return passed. A separate admission trial on these bytes took 11.63 s after 190 s hidden. These are controlled trials, not evidence that every broadcast works.
* At 19:35 UTC, app `2278917c393e74e43a5658da847b01969c5d0547b0c5e39e62878f648585f67e` repeated the two-cell film with the first recognition response deliberately withheld. The previous build played through 162 seconds without saving a clip under that fault. The revised reader restarted once and saved one 38.05 s clip. The finish came 11.76 s into it. All seven frame correlations exceeded 0.98, with a mean of 0.986. The follower reached 37.32 s with 938 frames, no drops and decoded sound. This reproduces one way to miss a goal. It does not prove that a lost response caused the misses on the two laptops.

The separate Editor read the delivered tentative label and sharing time and inspected selected follower frames around the action in the first two runs. The attack and celebration made a useful, watchable sequence. The wording was clear and avoided naming an unverified scorer. No continuous review or listening by that reviewer was available. The design reviewer independently saw the Talk obstruction and confirmed the post and return controls were clear at the corrected phone and laptop widths. The pinned live player can still cover part of a shortcut while scrolling. A narrow window is not a physical phone.

The earlier physical run had an unsupported second-half and table claim while the first half was still in progress. Review of the initial correction found previews and a full-time summary could bypass it. Additional tests exercise negation, another fixture, a split announcement and a draw or points claim without matching support. The desk can revise once and abandon the place. Re-review found the specific regressions addressed and cautioned that mere mention of standings or the final whistle cannot establish every result. The last checks also require evidence of a draw or equality on points for those phrases. Actual prose from future programmes still needs factual and editorial review.

The pull request review reproduced a false rejection of a supported half-time prediction about improving after the break. A dedicated test failed on the previous code. The desk now checks each clause and separates cited forecasts from statements about play. The Editor found a past-tense comment about being unable to stop a goal could pass as a prediction. The additional test failed as reported. The updated checks reject that wording, mixed claims and past possibilities while retaining supported forecasts. All 20 asynchronous report checks passed. This is a narrow wording check and will miss some forms of speech.
