### 2026-12-04 · Encoded-video first-copy recheck

Measured main commit `88186ba3ece9cdce968f3212c9c4618af4caf072`. First copies passed the four-viewer room that previously lost its host links and the mixed-upload room. In the 450 kbit/s room, worst aggregate stalls were 200 viewer-seconds with first copies on, 206 with them off and 109 on the preceding release. The 91-second excess over the preceding release exc

All 90 local trials ran sequentially in Chrome 158.0.8127.108 on the same Mac. Each used 200 seconds of encoded H.264 video with automatic clips. Runs 5 and 10 also used a generated tone. The failed room used --viewers 4 --sharer-kbit 700 --viewer-kbit 300,300,6000,300 initially. Each 300 kbit/s vie

The earlier 0/80/12 viewer-second result preceded the withdrawn-clip transport fix. The 3 December qualification also included post-fix encoded trials. This recheck uses ten matched trials per arm in each room. First-five spreads exceeded between-arm median differences in all three rooms. All nine p

| Room | First five | Extension required | Pooled ten | Helped |
| --- | --- | --- | --- | --- |
| failed | unclear | Yes | pass | No |
| tight | fail | Yes | fail | No |
| mixed | unclear | Yes | pass | No |

#### failed · First five

| Arm | Stalled seconds, all runs | Median | Worst | Slowest start median | Slowest start worst | No picture runs | Healthy-link loss runs | Sound run 5 / 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| on | 0, 0, 0, 0, 0 | 0 | 0 | 21 | 22 | 0 | 0 | {"5": true} |
| off | 0, 0, 0, 0, 0 | 0 | 0 | 27 | 36 | 0 | 3 | {"5": true} |
| before | 0, 0, 0, 0, 5 | 0 | 5 | 27 | 29 | 0 | 5 | {"5": false} |

Decision notes: stalls widest within-arm range 5.00 s exceeds smallest median gap 0.00 s; slowest start widest within-arm range 12.00 s exceeds smallest median gap 6.00 s

Off / before comparison: `{&quot;slowestStart&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0, &quot;widestWithinArmRange&quot;: 12}, &quot;stalls&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0, &quot;widestWithinArmRange&quot;: 5}}`

#### failed · Pooled ten

| Arm | Stalled seconds, all runs | Median | Worst | Slowest start median | Slowest start worst | No picture runs | Healthy-link loss runs | Sound run 5 / 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| on | 0, 0, 0, 0, 0, 0, 0, 0, 0, 1 | 0 | 1 | 21 | 22 | 0 | 0 | {"10": true, "5": true} |
| off | 0, 0, 0, 0, 0, 0, 0, 0, 0, 2 | 0 | 2 | 27 | 36 | 0 | 5 | {"10": false, "5": true} |
| before | 0, 0, 0, 0, 5, 0, 0, 0, 0, 5 | 0 | 5 | 26 | 29 | 0 | 8 | {"10": false, "5": false} |

Decision notes: stalls widest within-arm range 5.00 s exceeds smallest median gap 0.00 s; slowest start widest within-arm range 12.00 s exceeds smallest median gap 5.00 s

Off / before comparison: `{&quot;slowestStart&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 1.0, &quot;widestWithinArmRange&quot;: 12}, &quot;stalls&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0.0, &quot;widestWithinArmRange&quot;: 5}}`

#### tight · First five

| Arm | Stalled seconds, all runs | Median | Worst | Slowest start median | Slowest start worst | No picture runs | Healthy-link loss runs | Sound run 5 / 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| on | 0, 0, 0, 0, 200 | 0 | 200 | 22 | 22 | 0 | 1 | {"5": false} |
| off | 0, 0, 0, 0, 206 | 0 | 206 | 26 | 28 | 1 | 3 | {"5": false} |
| before | 0, 0, 0, 0, 109 | 0 | 109 | 27 | 34 | 0 | Unknown | {"5": false} |

Decision notes: on sound failed in run 5; healthy-link loss evidence incomplete against before, run 5; stalls widest within-arm range 206.00 s exceeds smallest median gap 0.00 s; slowest start widest within-arm range 9.00 s exceeds smallest median gap 4.00 s; worst stalls exceeds before by 91.00 s (limit 5 s)

Off / before comparison: `{&quot;slowestStart&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 1, &quot;widestWithinArmRange&quot;: 9}, &quot;stalls&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0, &quot;widestWithinArmRange&quot;: 206}}`

#### tight · Pooled ten

| Arm | Stalled seconds, all runs | Median | Worst | Slowest start median | Slowest start worst | No picture runs | Healthy-link loss runs | Sound run 5 / 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| on | 0, 0, 0, 0, 200, 0, 0, 0, 0, 112 | 0 | 200 | 22 | 24 | 0 | 2 | {"10": false, "5": false} |
| off | 0, 0, 0, 0, 206, 0, 0, 0, 0, 46 | 0 | 206 | 26 | 50 | 1 | 5 | {"10": false, "5": false} |
| before | 0, 0, 0, 0, 109, 0, 0, 0, 0, 104 | 0 | 109 | 26 | 34 | 0 | Unknown | {"10": false, "5": false} |

Decision notes: on sound failed in run 5; on sound failed in run 10; healthy-link loss evidence incomplete against before, run 5; healthy-link loss evidence incomplete against before, run 9; healthy-link loss evidence incomplete against before, run 10; stalls widest within-arm range 206.00 s exceeds smallest median gap 0.00 s; slowest start widest within-arm range 26.00 s exceeds smallest median gap 4.00 s; worst stalls exceeds before by 91.00 s (limit 5 s)

Off / before comparison: `{&quot;slowestStart&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0.0, &quot;widestWithinArmRange&quot;: 26}, &quot;stalls&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0.0, &quot;widestWithinArmRange&quot;: 206}}`

#### mixed · First five

| Arm | Stalled seconds, all runs | Median | Worst | Slowest start median | Slowest start worst | No picture runs | Healthy-link loss runs | Sound run 5 / 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| on | 0, 0, 0, 0, 0 | 0 | 0 | 22 | 23 | 0 | 0 | {"5": true} |
| off | 0, 0, 0, 0, 0 | 0 | 0 | 24 | 29 | 0 | 3 | {"5": true} |
| before | 0, 1, 67, 0, 0 | 0 | 67 | 23 | 30 | 0 | 4 | {"5": true} |

Decision notes: stalls widest within-arm range 67.00 s exceeds smallest median gap 0.00 s; slowest start widest within-arm range 8.00 s exceeds smallest median gap 1.00 s

Off / before comparison: `{&quot;slowestStart&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 1, &quot;widestWithinArmRange&quot;: 8}, &quot;stalls&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0, &quot;widestWithinArmRange&quot;: 67}}`

#### mixed · Pooled ten

| Arm | Stalled seconds, all runs | Median | Worst | Slowest start median | Slowest start worst | No picture runs | Healthy-link loss runs | Sound run 5 / 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| on | 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 | 0 | 0 | 22 | 23 | 0 | 0 | {"10": true, "5": true} |
| off | 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 | 0 | 0 | 23.5 | 29 | 0 | 5 | {"10": true, "5": true} |
| before | 0, 1, 67, 0, 0, 0, 0, 0, 0, 0 | 0 | 67 | 23 | 48 | 0 | 9 | {"10": true, "5": true} |

Decision notes: stalls widest within-arm range 67.00 s exceeds smallest median gap 0.00 s; slowest start widest within-arm range 26.00 s exceeds smallest median gap 1.00 s

Off / before comparison: `{&quot;slowestStart&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0.5, &quot;widestWithinArmRange&quot;: 26}, &quot;stalls&quot;: {&quot;gapExceedsSpread&quot;: false, &quot;medianGap&quot;: 0.0, &quot;widestWithinArmRange&quot;: 67}}`

#### Per viewer

| Room | Arm | Run | Viewer | secondsToPicture | stalls | secondsStalled | highestRung | fromSharerPercent | surpriseStops | secondsChoosing |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| failed | on | 1 | viewer-1 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 1 | viewer-2 | 21 | 0 | 0 | 2 | 7 | 0 | 0 |
| failed | on | 1 | viewer-3 | 21 | 0 | 0 | 2 | 93 | 0 | 0 |
| failed | on | 1 | viewer-4 | 21 | 0 | 0 | 2 | 3 | 0 | 0 |
| failed | off | 1 | viewer-1 | 25 | 0 | 0 | 2 | 35 | 0 | 0 |
| failed | off | 1 | viewer-2 | 27 | 0 | 0 | 2 | 38 | 0 | 0 |
| failed | off | 1 | viewer-3 | 25 | 0 | 0 | 2 | 44 | 0 | 0 |
| failed | off | 1 | viewer-4 | 22 | 0 | 0 | 2 | 44 | 0 | 0 |
| failed | before | 1 | viewer-1 | 26 | 0 | 0 | 2 | 38 | 0 | 0 |
| failed | before | 1 | viewer-2 | 25 | 0 | 0 | 2 | 36 | 0 | 0 |
| failed | before | 1 | viewer-3 | 26 | 0 | 0 | 2 | 46 | 0 | 0 |
| failed | before | 1 | viewer-4 | 23 | 0 | 0 | 2 | 42 | 0 | 0 |
| tight | on | 1 | viewer-1 | 22 | 0 | 0 | 2 | 21 | 0 | 0 |
| tight | on | 1 | viewer-2 | 22 | 0 | 0 | 2 | 39 | 0 | 0 |
| tight | on | 1 | viewer-3 | 21 | 0 | 0 | 2 | 40 | 0 | 0 |
| tight | off | 1 | viewer-1 | 24 | 0 | 0 | 2 | 55 | 0 | 0 |
| tight | off | 1 | viewer-2 | 24 | 0 | 0 | 2 | 47 | 0 | 0 |
| tight | off | 1 | viewer-3 | 25 | 0 | 0 | 2 | 51 | 0 | 0 |
| tight | before | 1 | viewer-1 | 25 | 0 | 0 | 2 | 51 | 0 | 0 |
| tight | before | 1 | viewer-2 | 25 | 0 | 0 | 2 | 48 | 0 | 0 |
| tight | before | 1 | viewer-3 | 25 | 0 | 0 | 2 | 51 | 0 | 0 |
| mixed | on | 1 | viewer-1 | 21 | 0 | 0 | 2 | 57 | 0 | 0 |
| mixed | on | 1 | viewer-2 | 21 | 0 | 0 | 2 | 4 | 0 | 0 |
| mixed | on | 1 | viewer-3 | 21 | 0 | 0 | 2 | 3 | 0 | 0 |
| mixed | on | 1 | viewer-4 | 21 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | off | 1 | viewer-1 | 22 | 0 | 0 | 2 | 47 | 0 | 0 |
| mixed | off | 1 | viewer-2 | 23 | 0 | 0 | 2 | 41 | 0 | 0 |
| mixed | off | 1 | viewer-3 | 22 | 0 | 0 | 2 | 34 | 0 | 0 |
| mixed | off | 1 | viewer-4 | 23 | 0 | 0 | 2 | 40 | 0 | 0 |
| mixed | before | 1 | viewer-1 | 22 | 0 | 0 | 2 | 42 | 0 | 0 |
| mixed | before | 1 | viewer-2 | 22 | 0 | 0 | 2 | 43 | 0 | 0 |
| mixed | before | 1 | viewer-3 | 22 | 0 | 0 | 2 | 32 | 0 | 0 |
| mixed | before | 1 | viewer-4 | 22 | 0 | 0 | 2 | 37 | 0 | 0 |
| failed | on | 2 | viewer-1 | 21 | 0 | 0 | 2 | 3 | 0 | 0 |
| failed | on | 2 | viewer-2 | 21 | 0 | 0 | 2 | 94 | 0 | 0 |
| failed | on | 2 | viewer-3 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 2 | viewer-4 | 21 | 0 | 0 | 2 | 3 | 0 | 0 |
| failed | off | 2 | viewer-1 | 23 | 0 | 0 | 2 | 35 | 0 | 0 |
| failed | off | 2 | viewer-2 | 22 | 0 | 0 | 2 | 54 | 0 | 0 |
| failed | off | 2 | viewer-3 | 24 | 0 | 0 | 2 | 31 | 0 | 0 |
| failed | off | 2 | viewer-4 | 22 | 0 | 0 | 2 | 43 | 0 | 0 |
| failed | before | 2 | viewer-1 | 28 | 0 | 0 | 2 | 29 | 0 | 0 |
| failed | before | 2 | viewer-2 | 29 | 0 | 0 | 2 | 30 | 0 | 0 |
| failed | before | 2 | viewer-3 | 23 | 0 | 0 | 2 | 54 | 0 | 0 |
| failed | before | 2 | viewer-4 | 26 | 0 | 0 | 2 | 47 | 0 | 0 |
| tight | on | 2 | viewer-1 | 22 | 0 | 0 | 2 | 21 | 0 | 0 |
| tight | on | 2 | viewer-2 | 22 | 0 | 0 | 2 | 39 | 0 | 0 |
| tight | on | 2 | viewer-3 | 21 | 0 | 0 | 2 | 40 | 0 | 0 |
| tight | off | 2 | viewer-1 | 24 | 0 | 0 | 2 | 60 | 0 | 0 |
| tight | off | 2 | viewer-2 | 25 | 0 | 0 | 2 | 60 | 0 | 0 |
| tight | off | 2 | viewer-3 | 24 | 0 | 0 | 2 | 36 | 0 | 0 |
| tight | before | 2 | viewer-1 | 24 | 0 | 0 | 2 | 54 | 0 | 0 |
| tight | before | 2 | viewer-2 | 24 | 0 | 0 | 2 | 44 | 0 | 0 |
| tight | before | 2 | viewer-3 | 25 | 0 | 0 | 2 | 54 | 0 | 0 |
| mixed | on | 2 | viewer-1 | 22 | 0 | 0 | 2 | 2 | 0 | 0 |
| mixed | on | 2 | viewer-2 | 22 | 0 | 0 | 2 | 3 | 0 | 0 |
| mixed | on | 2 | viewer-3 | 21 | 0 | 0 | 2 | 73 | 0 | 0 |
| mixed | on | 2 | viewer-4 | 22 | 0 | 0 | 2 | 23 | 0 | 0 |
| mixed | off | 2 | viewer-1 | 24 | 0 | 0 | 2 | 41 | 0 | 0 |
| mixed | off | 2 | viewer-2 | 22 | 0 | 0 | 2 | 37 | 0 | 0 |
| mixed | off | 2 | viewer-3 | 24 | 0 | 0 | 2 | 46 | 0 | 0 |
| mixed | off | 2 | viewer-4 | 24 | 0 | 0 | 2 | 34 | 0 | 0 |
| mixed | before | 2 | viewer-1 | 22 | 1 | 1 | 2 | 42 | 0 | 0 |
| mixed | before | 2 | viewer-2 | 23 | 0 | 0 | 2 | 46 | 0 | 0 |
| mixed | before | 2 | viewer-3 | 23 | 0 | 0 | 2 | 30 | 0 | 0 |
| mixed | before | 2 | viewer-4 | 22 | 0 | 0 | 2 | 39 | 0 | 0 |
| failed | on | 3 | viewer-1 | 21 | 0 | 0 | 2 | 96 | 0 | 0 |
| failed | on | 3 | viewer-2 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 3 | viewer-3 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 3 | viewer-4 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | off | 3 | viewer-1 | 26 | 0 | 0 | 2 | 50 | 0 | 0 |
| failed | off | 3 | viewer-2 | 27 | 0 | 0 | 2 | 33 | 0 | 0 |
| failed | off | 3 | viewer-3 | 26 | 0 | 0 | 2 | 33 | 0 | 0 |
| failed | off | 3 | viewer-4 | 22 | 0 | 0 | 2 | 38 | 0 | 0 |
| failed | before | 3 | viewer-1 | 24 | 0 | 0 | 2 | 47 | 0 | 0 |
| failed | before | 3 | viewer-2 | 25 | 0 | 0 | 2 | 40 | 0 | 0 |
| failed | before | 3 | viewer-3 | 24 | 0 | 0 | 2 | 37 | 0 | 0 |
| failed | before | 3 | viewer-4 | 25 | 0 | 0 | 2 | 38 | 0 | 0 |
| tight | on | 3 | viewer-1 | 22 | 0 | 0 | 2 | 20 | 0 | 0 |
| tight | on | 3 | viewer-2 | 21 | 0 | 0 | 2 | 39 | 0 | 0 |
| tight | on | 3 | viewer-3 | 22 | 0 | 0 | 2 | 41 | 0 | 0 |
| tight | off | 3 | viewer-1 | 25 | 0 | 0 | 2 | 56 | 0 | 0 |
| tight | off | 3 | viewer-2 | 26 | 0 | 0 | 2 | 48 | 0 | 0 |
| tight | off | 3 | viewer-3 | 25 | 0 | 0 | 2 | 43 | 0 | 0 |
| tight | before | 3 | viewer-1 | 27 | 0 | 0 | 2 | 46 | 0 | 0 |
| tight | before | 3 | viewer-2 | 27 | 0 | 0 | 2 | 50 | 0 | 0 |
| tight | before | 3 | viewer-3 | 27 | 0 | 0 | 2 | 51 | 0 | 0 |
| mixed | on | 3 | viewer-1 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| mixed | on | 3 | viewer-2 | 21 | 0 | 0 | 2 | 39 | 0 | 0 |
| mixed | on | 3 | viewer-3 | 21 | 0 | 0 | 2 | 58 | 0 | 0 |
| mixed | on | 3 | viewer-4 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| mixed | off | 3 | viewer-1 | 23 | 0 | 0 | 2 | 34 | 0 | 0 |
| mixed | off | 3 | viewer-2 | 23 | 0 | 0 | 2 | 40 | 0 | 0 |
| mixed | off | 3 | viewer-3 | 22 | 0 | 0 | 2 | 53 | 0 | 0 |
| mixed | off | 3 | viewer-4 | 23 | 0 | 0 | 2 | 30 | 0 | 0 |
| mixed | before | 3 | viewer-1 | 23 | 1 | 16 | 3 | 38 | 0 | 5 |
| mixed | before | 3 | viewer-2 | 22 | 1 | 17 | 3 | 42 | 0 | 5 |
| mixed | before | 3 | viewer-3 | 22 | 1 | 17 | 3 | 41 | 0 | 6 |
| mixed | before | 3 | viewer-4 | 22 | 1 | 17 | 3 | 37 | 0 | 6 |
| failed | on | 4 | viewer-1 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 4 | viewer-2 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 4 | viewer-3 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 4 | viewer-4 | 21 | 0 | 0 | 2 | 96 | 0 | 0 |
| failed | off | 4 | viewer-1 | 24 | 0 | 0 | 2 | 33 | 0 | 0 |
| failed | off | 4 | viewer-2 | 25 | 0 | 0 | 2 | 38 | 0 | 0 |
| failed | off | 4 | viewer-3 | 27 | 0 | 0 | 2 | 43 | 0 | 0 |
| failed | off | 4 | viewer-4 | 26 | 0 | 0 | 2 | 49 | 0 | 0 |
| failed | before | 4 | viewer-1 | 27 | 0 | 0 | 2 | 39 | 0 | 0 |
| failed | before | 4 | viewer-2 | 25 | 0 | 0 | 2 | 35 | 0 | 0 |
| failed | before | 4 | viewer-3 | 24 | 0 | 0 | 2 | 39 | 0 | 0 |
| failed | before | 4 | viewer-4 | 28 | 0 | 0 | 2 | 46 | 0 | 0 |
| tight | on | 4 | viewer-1 | 22 | 0 | 0 | 2 | 33 | 0 | 0 |
| tight | on | 4 | viewer-2 | 22 | 0 | 0 | 2 | 27 | 0 | 0 |
| tight | on | 4 | viewer-3 | 21 | 0 | 0 | 2 | 39 | 0 | 0 |
| tight | off | 4 | viewer-1 | 27 | 0 | 0 | 2 | 49 | 0 | 0 |
| tight | off | 4 | viewer-2 | 28 | 0 | 0 | 2 | 43 | 0 | 0 |
| tight | off | 4 | viewer-3 | 27 | 0 | 0 | 2 | 52 | 0 | 0 |
| tight | before | 4 | viewer-1 | 27 | 0 | 0 | 2 | 52 | 0 | 0 |
| tight | before | 4 | viewer-2 | 26 | 0 | 0 | 2 | 46 | 0 | 0 |
| tight | before | 4 | viewer-3 | 26 | 0 | 0 | 2 | 56 | 0 | 0 |
| mixed | on | 4 | viewer-1 | 21 | 0 | 0 | 2 | 39 | 0 | 0 |
| mixed | on | 4 | viewer-2 | 22 | 0 | 0 | 2 | 55 | 0 | 0 |
| mixed | on | 4 | viewer-3 | 21 | 0 | 0 | 2 | 4 | 0 | 0 |
| mixed | on | 4 | viewer-4 | 21 | 0 | 0 | 2 | 4 | 0 | 0 |
| mixed | off | 4 | viewer-1 | 25 | 0 | 0 | 2 | 15 | 0 | 0 |
| mixed | off | 4 | viewer-2 | 23 | 0 | 0 | 2 | 45 | 0 | 0 |
| mixed | off | 4 | viewer-3 | 23 | 0 | 0 | 2 | 45 | 0 | 0 |
| mixed | off | 4 | viewer-4 | 23 | 0 | 0 | 2 | 46 | 0 | 0 |
| mixed | before | 4 | viewer-1 | 23 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | before | 4 | viewer-2 | 23 | 0 | 0 | 2 | 41 | 0 | 0 |
| mixed | before | 4 | viewer-3 | 23 | 0 | 0 | 2 | 36 | 0 | 0 |
| mixed | before | 4 | viewer-4 | 25 | 0 | 0 | 2 | 45 | 0 | 0 |
| failed | on | 5 | viewer-1 | 22 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 5 | viewer-2 | 22 | 0 | 0 | 2 | 4 | 0 | 0 |
| failed | on | 5 | viewer-3 | 21 | 0 | 0 | 2 | 95 | 0 | 0 |
| failed | on | 5 | viewer-4 | 22 | 0 | 0 | 2 | 3 | 0 | 0 |
| failed | off | 5 | viewer-1 | 30 | 0 | 0 | 2 | 45 | 0 | 0 |
| failed | off | 5 | viewer-2 | 26 | 0 | 0 | 2 | 32 | 0 | 0 |
| failed | off | 5 | viewer-3 | 36 | 0 | 0 | 2 | 46 | 0 | 0 |
| failed | off | 5 | viewer-4 | 26 | 0 | 0 | 2 | 52 | 0 | 0 |
| failed | before | 5 | viewer-1 | 25 | 0 | 0 | 2 | 45 | 0 | 0 |
| failed | before | 5 | viewer-2 | 27 | 0 | 0 | 2 | 46 | 0 | 0 |
| failed | before | 5 | viewer-3 | 27 | 2 | 5 | 3 | 44 | 0 | 0 |
| failed | before | 5 | viewer-4 | 27 | 0 | 0 | 2 | 41 | 0 | 0 |
| tight | on | 5 | viewer-1 | 22 | 3 | 56 | 3 | 0 | 0 | 0 |
| tight | on | 5 | viewer-2 | 22 | 3 | 69 | 3 | 43 | 0 | 0 |
| tight | on | 5 | viewer-3 | 22 | 3 | 75 | 3 | 90 | 0 | 0 |
| tight | off | 5 | viewer-1 | 26 | 7 | 71 | 4 | 40 | 0 | 16 |
| tight | off | 5 | viewer-2 | 26 | 7 | 67 | 4 | 43 | 0 | 21 |
| tight | off | 5 | viewer-3 | 26 | 6 | 68 | 4 | 51 | 0 | 20 |
| tight | before | 5 | viewer-1 | 33 | 4 | 37 | 5 | 50 | 0 | 11 |
| tight | before | 5 | viewer-2 | 34 | 6 | 38 | 5 | 34 | 0 | 16 |
| tight | before | 5 | viewer-3 | 33 | 4 | 34 | 4 | 51 | 0 | 22 |
| mixed | on | 5 | viewer-1 | 23 | 0 | 0 | 2 | 75 | 0 | 0 |
| mixed | on | 5 | viewer-2 | 22 | 0 | 0 | 2 | 2 | 0 | 0 |
| mixed | on | 5 | viewer-3 | 22 | 0 | 0 | 2 | 3 | 0 | 0 |
| mixed | on | 5 | viewer-4 | 22 | 0 | 0 | 2 | 21 | 0 | 0 |
| mixed | off | 5 | viewer-1 | 27 | 0 | 0 | 2 | 42 | 0 | 0 |
| mixed | off | 5 | viewer-2 | 27 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | off | 5 | viewer-3 | 29 | 0 | 0 | 2 | 34 | 0 | 0 |
| mixed | off | 5 | viewer-4 | 29 | 0 | 0 | 2 | 33 | 0 | 0 |
| mixed | before | 5 | viewer-1 | 28 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | before | 5 | viewer-2 | 30 | 0 | 0 | 2 | 26 | 0 | 0 |
| mixed | before | 5 | viewer-3 | 27 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | before | 5 | viewer-4 | 29 | 0 | 0 | 2 | 41 | 0 | 0 |
| failed | on | 6 | viewer-1 | 21 | 0 | 0 | 2 | 3 | 0 | 0 |
| failed | on | 6 | viewer-2 | 21 | 0 | 0 | 2 | 93 | 0 | 0 |
| failed | on | 6 | viewer-3 | 21 | 0 | 0 | 2 | 5 | 0 | 0 |
| failed | on | 6 | viewer-4 | 21 | 0 | 0 | 2 | 3 | 0 | 0 |
| failed | off | 6 | viewer-1 | 25 | 0 | 0 | 3 | 52 | 1 | 0 |
| failed | off | 6 | viewer-2 | 27 | 0 | 0 | 2 | 7 | 0 | 0 |
| failed | off | 6 | viewer-3 | 29 | 0 | 0 | 2 | 48 | 0 | 0 |
| failed | off | 6 | viewer-4 | 25 | 0 | 0 | 3 | 55 | 1 | 0 |
| failed | before | 6 | viewer-1 | 25 | 0 | 0 | 2 | 20 | 0 | 0 |
| failed | before | 6 | viewer-2 | 25 | 0 | 0 | 2 | 46 | 0 | 0 |
| failed | before | 6 | viewer-3 | 23 | 0 | 0 | 2 | 42 | 0 | 0 |
| failed | before | 6 | viewer-4 | 23 | 0 | 0 | 2 | 43 | 0 | 0 |
| tight | on | 6 | viewer-1 | 22 | 0 | 0 | 2 | 41 | 0 | 0 |
| tight | on | 6 | viewer-2 | 22 | 0 | 0 | 2 | 20 | 0 | 0 |
| tight | on | 6 | viewer-3 | 22 | 0 | 0 | 2 | 39 | 0 | 0 |
| tight | off | 6 | viewer-1 | 24 | 0 | 0 | 2 | 44 | 0 | 0 |
| tight | off | 6 | viewer-2 | 24 | 0 | 0 | 2 | 53 | 0 | 0 |
| tight | off | 6 | viewer-3 | 24 | 0 | 0 | 2 | 50 | 0 | 0 |
| tight | before | 6 | viewer-1 | 26 | 0 | 0 | 2 | 42 | 0 | 0 |
| tight | before | 6 | viewer-2 | 24 | 0 | 0 | 2 | 59 | 0 | 0 |
| tight | before | 6 | viewer-3 | 24 | 0 | 0 | 2 | 49 | 0 | 0 |
| mixed | on | 6 | viewer-1 | 21 | 0 | 0 | 2 | 5 | 0 | 0 |
| mixed | on | 6 | viewer-2 | 21 | 0 | 0 | 2 | 3 | 0 | 0 |
| mixed | on | 6 | viewer-3 | 21 | 0 | 0 | 2 | 36 | 0 | 0 |
| mixed | on | 6 | viewer-4 | 21 | 0 | 0 | 2 | 56 | 0 | 0 |
| mixed | off | 6 | viewer-1 | 22 | 0 | 0 | 2 | 28 | 0 | 0 |
| mixed | off | 6 | viewer-2 | 22 | 0 | 0 | 2 | 43 | 0 | 0 |
| mixed | off | 6 | viewer-3 | 22 | 0 | 0 | 2 | 35 | 0 | 0 |
| mixed | off | 6 | viewer-4 | 22 | 0 | 0 | 2 | 44 | 0 | 0 |
| mixed | before | 6 | viewer-1 | 23 | 0 | 0 | 2 | 49 | 0 | 0 |
| mixed | before | 6 | viewer-2 | 23 | 0 | 0 | 2 | 35 | 0 | 0 |
| mixed | before | 6 | viewer-3 | 23 | 0 | 0 | 2 | 11 | 0 | 0 |
| mixed | before | 6 | viewer-4 | 23 | 0 | 0 | 2 | 52 | 0 | 0 |
| failed | on | 7 | viewer-1 | 21 | 0 | 0 | 2 | 96 | 0 | 0 |
| failed | on | 7 | viewer-2 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 7 | viewer-3 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 7 | viewer-4 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | off | 7 | viewer-1 | 28 | 0 | 0 | 2 | 46 | 0 | 0 |
| failed | off | 7 | viewer-2 | 27 | 0 | 0 | 2 | 37 | 0 | 0 |
| failed | off | 7 | viewer-3 | 24 | 0 | 0 | 2 | 31 | 0 | 0 |
| failed | off | 7 | viewer-4 | 23 | 0 | 0 | 2 | 47 | 0 | 0 |
| failed | before | 7 | viewer-1 | 24 | 0 | 0 | 2 | 36 | 0 | 0 |
| failed | before | 7 | viewer-2 | 25 | 0 | 0 | 2 | 33 | 0 | 0 |
| failed | before | 7 | viewer-3 | 22 | 0 | 0 | 2 | 46 | 0 | 0 |
| failed | before | 7 | viewer-4 | 22 | 0 | 0 | 2 | 50 | 0 | 0 |
| tight | on | 7 | viewer-1 | 21 | 0 | 0 | 2 | 44 | 0 | 0 |
| tight | on | 7 | viewer-2 | 22 | 0 | 0 | 2 | 22 | 0 | 0 |
| tight | on | 7 | viewer-3 | 22 | 0 | 0 | 2 | 34 | 0 | 0 |
| tight | off | 7 | viewer-1 | 26 | 0 | 0 | 2 | 62 | 0 | 0 |
| tight | off | 7 | viewer-2 | 26 | 0 | 0 | 2 | 48 | 0 | 0 |
| tight | off | 7 | viewer-3 | 27 | 0 | 0 | 2 | 37 | 0 | 0 |
| tight | before | 7 | viewer-1 | 26 | 0 | 0 | 2 | 33 | 0 | 0 |
| tight | before | 7 | viewer-2 | 26 | 0 | 0 | 2 | 59 | 0 | 0 |
| tight | before | 7 | viewer-3 | 26 | 0 | 0 | 2 | 57 | 0 | 0 |
| mixed | on | 7 | viewer-1 | 21 | 0 | 0 | 2 | 4 | 0 | 0 |
| mixed | on | 7 | viewer-2 | 21 | 0 | 0 | 2 | 53 | 0 | 0 |
| mixed | on | 7 | viewer-3 | 22 | 0 | 0 | 2 | 33 | 0 | 0 |
| mixed | on | 7 | viewer-4 | 21 | 0 | 0 | 2 | 10 | 0 | 0 |
| mixed | off | 7 | viewer-1 | 23 | 0 | 0 | 2 | 33 | 0 | 0 |
| mixed | off | 7 | viewer-2 | 23 | 0 | 0 | 2 | 35 | 0 | 0 |
| mixed | off | 7 | viewer-3 | 23 | 0 | 0 | 2 | 48 | 0 | 0 |
| mixed | off | 7 | viewer-4 | 22 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | before | 7 | viewer-1 | 23 | 0 | 0 | 2 | 20 | 0 | 0 |
| mixed | before | 7 | viewer-2 | 24 | 0 | 0 | 2 | 46 | 0 | 0 |
| mixed | before | 7 | viewer-3 | 25 | 0 | 0 | 2 | 39 | 0 | 0 |
| mixed | before | 7 | viewer-4 | 24 | 0 | 0 | 2 | 36 | 0 | 0 |
| failed | on | 8 | viewer-1 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 8 | viewer-2 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 8 | viewer-3 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 8 | viewer-4 | 21 | 0 | 0 | 2 | 96 | 0 | 0 |
| failed | off | 8 | viewer-1 | 27 | 0 | 0 | 2 | 29 | 0 | 0 |
| failed | off | 8 | viewer-2 | 21 | 0 | 0 | 2 | 38 | 0 | 0 |
| failed | off | 8 | viewer-3 | 26 | 0 | 0 | 2 | 40 | 0 | 0 |
| failed | off | 8 | viewer-4 | 26 | 0 | 0 | 2 | 49 | 0 | 0 |
| failed | before | 8 | viewer-1 | 25 | 0 | 0 | 2 | 36 | 0 | 0 |
| failed | before | 8 | viewer-2 | 23 | 0 | 0 | 2 | 36 | 0 | 0 |
| failed | before | 8 | viewer-3 | 24 | 0 | 0 | 2 | 39 | 0 | 0 |
| failed | before | 8 | viewer-4 | 23 | 0 | 0 | 2 | 51 | 0 | 0 |
| tight | on | 8 | viewer-1 | 22 | 0 | 0 | 2 | 41 | 0 | 0 |
| tight | on | 8 | viewer-2 | 22 | 0 | 0 | 2 | 20 | 0 | 0 |
| tight | on | 8 | viewer-3 | 21 | 0 | 0 | 2 | 39 | 0 | 0 |
| tight | off | 8 | viewer-1 | 24 | 0 | 0 | 2 | 57 | 0 | 0 |
| tight | off | 8 | viewer-2 | 24 | 0 | 0 | 2 | 50 | 0 | 0 |
| tight | off | 8 | viewer-3 | 25 | 0 | 0 | 2 | 42 | 0 | 0 |
| tight | before | 8 | viewer-1 | 25 | 0 | 0 | 2 | 70 | 0 | 0 |
| tight | before | 8 | viewer-2 | 24 | 0 | 0 | 2 | 16 | 0 | 0 |
| tight | before | 8 | viewer-3 | 25 | 0 | 0 | 2 | 66 | 0 | 0 |
| mixed | on | 8 | viewer-1 | 21 | 0 | 0 | 2 | 60 | 0 | 0 |
| mixed | on | 8 | viewer-2 | 21 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | on | 8 | viewer-3 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| mixed | on | 8 | viewer-4 | 21 | 0 | 0 | 2 | 1 | 0 | 0 |
| mixed | off | 8 | viewer-1 | 22 | 0 | 0 | 2 | 46 | 0 | 0 |
| mixed | off | 8 | viewer-2 | 22 | 0 | 0 | 2 | 38 | 0 | 0 |
| mixed | off | 8 | viewer-3 | 23 | 0 | 0 | 2 | 35 | 0 | 0 |
| mixed | off | 8 | viewer-4 | 22 | 0 | 0 | 2 | 35 | 0 | 0 |
| mixed | before | 8 | viewer-1 | 23 | 0 | 0 | 2 | 33 | 0 | 0 |
| mixed | before | 8 | viewer-2 | 22 | 0 | 0 | 2 | 39 | 0 | 0 |
| mixed | before | 8 | viewer-3 | 21 | 0 | 0 | 2 | 49 | 0 | 0 |
| mixed | before | 8 | viewer-4 | 22 | 0 | 0 | 2 | 27 | 0 | 0 |
| failed | on | 9 | viewer-1 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 9 | viewer-2 | 21 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | on | 9 | viewer-3 | 21 | 0 | 0 | 2 | 95 | 0 | 0 |
| failed | on | 9 | viewer-4 | 21 | 0 | 0 | 2 | 4 | 0 | 0 |
| failed | off | 9 | viewer-1 | 24 | 0 | 0 | 2 | 33 | 0 | 0 |
| failed | off | 9 | viewer-2 | 23 | 0 | 0 | 2 | 39 | 0 | 0 |
| failed | off | 9 | viewer-3 | 24 | 0 | 0 | 2 | 47 | 0 | 0 |
| failed | off | 9 | viewer-4 | 24 | 0 | 0 | 2 | 42 | 0 | 0 |
| failed | before | 9 | viewer-1 | 24 | 0 | 0 | 2 | 41 | 0 | 0 |
| failed | before | 9 | viewer-2 | 25 | 0 | 0 | 2 | 41 | 0 | 0 |
| failed | before | 9 | viewer-3 | 24 | 0 | 0 | 2 | 45 | 0 | 0 |
| failed | before | 9 | viewer-4 | 26 | 0 | 0 | 2 | 40 | 0 | 0 |
| tight | on | 9 | viewer-1 | 21 | 0 | 0 | 2 | 42 | 0 | 0 |
| tight | on | 9 | viewer-2 | 22 | 0 | 0 | 2 | 38 | 0 | 0 |
| tight | on | 9 | viewer-3 | 22 | 0 | 0 | 2 | 20 | 0 | 0 |
| tight | off | 9 | viewer-1 | 28 | 0 | 0 | 2 | 50 | 0 | 0 |
| tight | off | 9 | viewer-2 | 28 | 0 | 0 | 2 | 55 | 0 | 0 |
| tight | off | 9 | viewer-3 | 27 | 0 | 0 | 2 | 49 | 0 | 0 |
| tight | before | 9 | viewer-1 | 26 | 0 | 0 | 2 | 72 | 0 | 0 |
| tight | before | 9 | viewer-2 | 25 | 0 | 0 | 2 | 69 | 0 | 0 |
| tight | before | 9 | viewer-3 | 25 | 0 | 0 | 2 | 4 | 0 | 0 |
| mixed | on | 9 | viewer-1 | 22 | 0 | 0 | 2 | 19 | 0 | 0 |
| mixed | on | 9 | viewer-2 | 22 | 0 | 0 | 2 | 3 | 0 | 0 |
| mixed | on | 9 | viewer-3 | 22 | 0 | 0 | 2 | 2 | 0 | 0 |
| mixed | on | 9 | viewer-4 | 21 | 0 | 0 | 2 | 76 | 0 | 0 |
| mixed | off | 9 | viewer-1 | 23 | 0 | 0 | 2 | 42 | 0 | 0 |
| mixed | off | 9 | viewer-2 | 25 | 0 | 0 | 2 | 39 | 0 | 0 |
| mixed | off | 9 | viewer-3 | 23 | 0 | 0 | 2 | 35 | 0 | 0 |
| mixed | off | 9 | viewer-4 | 25 | 0 | 0 | 2 | 45 | 0 | 0 |
| mixed | before | 9 | viewer-1 | 22 | 0 | 0 | 2 | 51 | 0 | 0 |
| mixed | before | 9 | viewer-2 | 23 | 0 | 0 | 2 | 42 | 0 | 0 |
| mixed | before | 9 | viewer-3 | 23 | 0 | 0 | 2 | 31 | 0 | 0 |
| mixed | before | 9 | viewer-4 | 22 | 0 | 0 | 2 | 38 | 0 | 0 |
| failed | on | 10 | viewer-1 | 22 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 10 | viewer-2 | 21 | 1 | 1 | 2 | 96 | 0 | 0 |
| failed | on | 10 | viewer-3 | 22 | 0 | 0 | 2 | 1 | 0 | 0 |
| failed | on | 10 | viewer-4 | 22 | 0 | 0 | 2 | 2 | 0 | 0 |
| failed | off | 10 | viewer-1 | 28 | 0 | 0 | 2 | 43 | 0 | 0 |
| failed | off | 10 | viewer-2 | 28 | 1 | 2 | 3 | 31 | 0 | 0 |
| failed | off | 10 | viewer-3 | 24 | 0 | 0 | 2 | 53 | 0 | 0 |
| failed | off | 10 | viewer-4 | 24 | 0 | 0 | 2 | 54 | 0 | 0 |
| failed | before | 10 | viewer-1 | 25 | 0 | 0 | 2 | 42 | 0 | 0 |
| failed | before | 10 | viewer-2 | 25 | 1 | 4 | 3 | 52 | 0 | 5 |
| failed | before | 10 | viewer-3 | 27 | 1 | 1 | 2 | 35 | 0 | 0 |
| failed | before | 10 | viewer-4 | 26 | 0 | 0 | 2 | 42 | 0 | 0 |
| tight | on | 10 | viewer-1 | 24 | 5 | 37 | 4 | 12 | 0 | 19 |
| tight | on | 10 | viewer-2 | 24 | 5 | 37 | 4 | 58 | 0 | 19 |
| tight | on | 10 | viewer-3 | 24 | 3 | 38 | 4 | 51 | 0 | 16 |
| tight | off | 10 | viewer-1 | 50 | 7 | 26 | 6 | 50 | 0 | 16 |
| tight | off | 10 | viewer-2 | 34 | 3 | 11 | 5 | 29 | 0 | 10 |
| tight | off | 10 | viewer-3 | 34 | 2 | 9 | 4 | 45 | 0 | 7 |
| tight | before | 10 | viewer-1 | 27 | 7 | 37 | 6 | 37 | 0 | 23 |
| tight | before | 10 | viewer-2 | 27 | 7 | 34 | 4 | 66 | 0 | 21 |
| tight | before | 10 | viewer-3 | 27 | 7 | 33 | 4 | 29 | 0 | 19 |
| mixed | on | 10 | viewer-1 | 22 | 0 | 0 | 2 | 4 | 0 | 0 |
| mixed | on | 10 | viewer-2 | 22 | 0 | 0 | 2 | 7 | 0 | 0 |
| mixed | on | 10 | viewer-3 | 22 | 0 | 0 | 2 | 32 | 0 | 0 |
| mixed | on | 10 | viewer-4 | 22 | 0 | 0 | 2 | 60 | 0 | 0 |
| mixed | off | 10 | viewer-1 | 28 | 0 | 0 | 2 | 27 | 0 | 0 |
| mixed | off | 10 | viewer-2 | 27 | 0 | 0 | 2 | 41 | 0 | 0 |
| mixed | off | 10 | viewer-3 | 28 | 0 | 0 | 2 | 35 | 0 | 0 |
| mixed | off | 10 | viewer-4 | 28 | 0 | 0 | 2 | 44 | 0 | 0 |
| mixed | before | 10 | viewer-1 | 25 | 0 | 0 | 2 | 48 | 0 | 0 |
| mixed | before | 10 | viewer-2 | 25 | 0 | 0 | 2 | 24 | 0 | 0 |
| mixed | before | 10 | viewer-3 | 48 | 0 | 0 | 2 | 29 | 0 | 0 |
| mixed | before | 10 | viewer-4 | 26 | 0 | 0 | 2 | 48 | 0 | 0 |

#### Per run and sharer

| Room | Arm | Run | Status | Rotation | Host MB | Fewest links | Second | No picture | Healthy-link loss | Sound continuous | First copies started | Offered again | Gave up |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| failed | on | 1 | completed | 0 | 15.49 | 4 | 0 | No | No | Unknown | 98 | 0 | 0 |
| failed | off | 1 | completed | 0 | 16.39 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| failed | before | 1 | completed | 0 | 15.86 | 3 | 164 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| tight | on | 1 | completed | 0 | 10.27 | 3 | 0 | No | No | Unknown | 99 | 0 | 0 |
| tight | off | 1 | completed | 0 | 11.11 | 2 | 114 | No | Yes | Unknown | 0 | 0 | 0 |
| tight | before | 1 | completed | 0 | 11.1 | 3 | 0 | No | No | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 1 | completed | 0 | 13.36 | 4 | 0 | No | No | Unknown | 98 | 0 | 0 |
| mixed | off | 1 | completed | 0 | 14.17 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| mixed | before | 1 | completed | 0 | 14.49 | 3 | 164 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| failed | on | 2 | completed | 1 | 15.38 | 4 | 0 | No | No | Unknown | 97 | 0 | 0 |
| failed | off | 2 | completed | 1 | 16.35 | 3 | 108 | No | Yes | Unknown | 0 | 0 | 0 |
| failed | before | 2 | completed | 1 | 15.57 | 2 | 164 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| tight | on | 2 | completed | 0 | 10.27 | 3 | 0 | No | No | Unknown | 99 | 2 | 0 |
| tight | off | 2 | completed | 0 | 11.08 | 3 | 0 | No | No | Unknown | 0 | 0 | 0 |
| tight | before | 2 | completed | 0 | 11.1 | 2 | 112 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 2 | completed | 1 | 13.3 | 4 | 0 | No | No | Unknown | 98 | 0 | 0 |
| mixed | off | 2 | completed | 1 | 14.7 | 3 | 100 | No | Yes | Unknown | 0 | 0 | 0 |
| mixed | before | 2 | completed | 1 | 14.22 | 2 | 184 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| failed | on | 3 | completed | 2 | 15.21 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| failed | off | 3 | completed | 2 | 15.95 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| failed | before | 3 | completed | 2 | 16 | 3 | 167 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| tight | on | 3 | completed | 0 | 10.26 | 3 | 0 | No | No | Unknown | 99 | 2 | 0 |
| tight | off | 3 | completed | 0 | 11.11 | 2 | 115 | No | Yes | Unknown | 0 | 0 | 0 |
| tight | before | 3 | completed | 0 | 11.11 | 3 | 0 | No | No | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 3 | completed | 2 | 13.25 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| mixed | off | 3 | completed | 2 | 14.11 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| mixed | before | 3 | completed | 2 | 11.62 | 0 | 164 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| failed | on | 4 | completed | 3 | 15.21 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| failed | off | 4 | completed | 3 | 16.31 | 3 | 146 | No | Yes | Unknown | 0 | 0 | 0 |
| failed | before | 4 | completed | 3 | 15.79 | 3 | 164 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| tight | on | 4 | completed | 0 | 10.26 | 3 | 0 | No | No | Unknown | 99 | 5 | 0 |
| tight | off | 4 | completed | 0 | 11.02 | 3 | 0 | No | No | Unknown | 0 | 0 | 0 |
| tight | before | 4 | completed | 0 | 11.05 | 2 | 111 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 4 | completed | 3 | 13.35 | 4 | 0 | No | No | Unknown | 98 | 0 | 0 |
| mixed | off | 4 | completed | 3 | 14.19 | 3 | 90 | No | Yes | Unknown | 0 | 0 | 0 |
| mixed | before | 4 | completed | 3 | 14.57 | 4 | 0 | No | No | Unknown | Unknown | Unknown | Unknown |
| failed | on | 5 | completed | 0 | 16.16 | 4 | 0 | No | No | Yes | 98 | 0 | 0 |
| failed | off | 5 | completed | 0 | 17.22 | 2 | 142 | No | Yes | Yes | 0 | 0 | 0 |
| failed | before | 5 | completed | 0 | 17.3 | 3 | 104 | No | Yes | No | Unknown | Unknown | Unknown |
| tight | on | 5 | completed | 0 | 9.6 | 0 | 114 | No | Yes | No | 60 | 26 | 16 |
| tight | off | 5 | stream_failure | 0 | 11.16 | 2 | 96 | Yes | Yes | No | 0 | 0 | 0 |
| tight | before | 5 | completed | 0 | 11.16 | 2 | 145 | No | Unknown | No | Unknown | Unknown | Unknown |
| mixed | on | 5 | completed | 0 | 13.96 | 4 | 0 | No | No | Yes | 99 | 9 | 0 |
| mixed | off | 5 | completed | 0 | 14.88 | 3 | 85 | No | Yes | Yes | 0 | 0 | 0 |
| mixed | before | 5 | completed | 0 | 14.88 | 3 | 119 | No | Yes | Yes | Unknown | Unknown | Unknown |
| failed | on | 6 | completed | 1 | 15.51 | 4 | 0 | No | No | Unknown | 98 | 0 | 0 |
| failed | off | 6 | completed | 1 | 15.22 | 3 | 25 | No | Yes | Unknown | 0 | 0 | 0 |
| failed | before | 6 | completed | 1 | 16.09 | 3 | 138 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| tight | on | 6 | completed | 0 | 10.27 | 3 | 0 | No | No | Unknown | 99 | 3 | 0 |
| tight | off | 6 | completed | 0 | 11.11 | 3 | 0 | No | No | Unknown | 0 | 0 | 0 |
| tight | before | 6 | completed | 0 | 11.06 | 2 | 118 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 6 | completed | 1 | 13.22 | 4 | 0 | No | No | Unknown | 99 | 1 | 0 |
| mixed | off | 6 | completed | 1 | 14.06 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| mixed | before | 6 | completed | 1 | 14.42 | 2 | 165 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| failed | on | 7 | completed | 2 | 15.18 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| failed | off | 7 | completed | 2 | 16.05 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| failed | before | 7 | completed | 2 | 15.35 | 2 | 164 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| tight | on | 7 | completed | 0 | 10.26 | 3 | 0 | No | No | Unknown | 99 | 4 | 0 |
| tight | off | 7 | completed | 0 | 11.11 | 3 | 0 | No | No | Unknown | 0 | 0 | 0 |
| tight | before | 7 | completed | 0 | 11.11 | 2 | 87 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 7 | completed | 2 | 13.22 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| mixed | off | 7 | completed | 2 | 14.35 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| mixed | before | 7 | completed | 2 | 14.48 | 3 | 163 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| failed | on | 8 | completed | 3 | 15.22 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| failed | off | 8 | completed | 3 | 16 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| failed | before | 8 | completed | 3 | 16.21 | 4 | 0 | No | No | Unknown | Unknown | Unknown | Unknown |
| tight | on | 8 | completed | 0 | 10.29 | 3 | 0 | No | No | Unknown | 99 | 0 | 0 |
| tight | off | 8 | completed | 0 | 11.11 | 2 | 154 | No | Yes | Unknown | 0 | 0 | 0 |
| tight | before | 8 | completed | 0 | 11.11 | 2 | 54 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 8 | completed | 3 | 13.24 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| mixed | off | 8 | completed | 3 | 14.2 | 3 | 125 | No | Yes | Unknown | 0 | 0 | 0 |
| mixed | before | 8 | completed | 3 | 14.4 | 2 | 163 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| failed | on | 9 | completed | 0 | 15.33 | 4 | 0 | No | No | Unknown | 98 | 0 | 0 |
| failed | off | 9 | completed | 0 | 16.48 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| failed | before | 9 | completed | 0 | 16.34 | 4 | 0 | No | No | Unknown | Unknown | Unknown | Unknown |
| tight | on | 9 | completed | 0 | 10.32 | 3 | 0 | No | No | Unknown | 99 | 0 | 0 |
| tight | off | 9 | completed | 0 | 11.08 | 3 | 0 | No | No | Unknown | 0 | 0 | 0 |
| tight | before | 9 | completed | 0 | 11.11 | 2 | 20 | No | Unknown | Unknown | Unknown | Unknown | Unknown |
| mixed | on | 9 | completed | 0 | 13.25 | 4 | 0 | No | No | Unknown | 99 | 0 | 0 |
| mixed | off | 9 | completed | 0 | 14.45 | 4 | 0 | No | No | Unknown | 0 | 0 | 0 |
| mixed | before | 9 | completed | 0 | 14.26 | 3 | 128 | No | Yes | Unknown | Unknown | Unknown | Unknown |
| failed | on | 10 | completed | 1 | 15.89 | 4 | 0 | No | No | Yes | 99 | 0 | 0 |
| failed | off | 10 | completed | 1 | 17.22 | 3 | 134 | No | Yes | No | 0 | 0 | 0 |
| failed | before | 10 | completed | 1 | 17.08 | 3 | 122 | No | Yes | No | Unknown | Unknown | Unknown |
| tight | on | 10 | completed | 0 | 10.87 | 2 | 112 | No | Yes | No | 71 | 39 | 36 |
| tight | off | 10 | completed | 0 | 11.16 | 2 | 156 | No | Yes | No | 0 | 0 | 0 |
| tight | before | 10 | completed | 0 | 11.16 | 1 | 166 | No | Unknown | No | Unknown | Unknown | Unknown |
| mixed | on | 10 | completed | 1 | 14.11 | 4 | 0 | No | No | Yes | 98 | 21 | 1 |
| mixed | off | 10 | completed | 1 | 14.83 | 3 | 144 | No | Yes | Yes | 0 | 0 | 0 |
| mixed | before | 10 | completed | 1 | 14.88 | 2 | 124 | No | Yes | Yes | Unknown | Unknown | Unknown |

#### Source hashes and safe traces

| Room | Arm | Run | Original JSON SHA-256 | Allowlisted trace |
| --- | --- | --- | --- | --- |
| failed | on | 1 | d494676ebd14833ac15194e6252c0b91a57562e1a11fde44a45ada84323ad5df |  |
| failed | off | 1 | a91aa5f27895d612cb21405697cdf8e82214f3cbf2fdfed0e01172e6aeb5eee9 |  |
| failed | before | 1 | 2243df3964ca1a6f16058ba82e893e3bc18c53d7729a7f96f1cfe007f37f3d46 | [safe trace](traces/failed-before-1.json.gz) |
| tight | on | 1 | 7a2660ecaf9f4d227aa389309c809d0de5336be909dd19f6f04f684129f4bca8 | [safe trace](traces/tight-on-1.json.gz) |
| tight | off | 1 | f32cdffea4b3508bea8d623bb8e7b370cb249b108ae578163350fe8d0b3c2448 | [safe trace](traces/tight-off-1.json.gz) |
| tight | before | 1 | 054ccd40b3e9a67f5dcc2282eeb5dab9ab183682a30a3f8c31f7526253b6e427 | [safe trace](traces/tight-before-1.json.gz) |
| mixed | on | 1 | ca0ddba0bcb7ca76c08b74c976821e9e61bc2f48905c74da61e701f2887f8328 |  |
| mixed | off | 1 | f886dd7c10e7e4794ce1ed2213398eef0e06f53c609d5f8367b421d3353aaa55 |  |
| mixed | before | 1 | ff187f277e5e6327ed933c24087801d85714bae2944f3efe9d02a6acdb69bcf9 | [safe trace](traces/mixed-before-1.json.gz) |
| failed | on | 2 | 532b38e955129a1593087181e2651d35a6319b84b94ee00ddeb6785a38b2d832 |  |
| failed | off | 2 | c77310930aa5a7a2702e455234f39ec0fab584350a6f08f51c7914083fcaadb7 | [safe trace](traces/failed-off-2.json.gz) |
| failed | before | 2 | ab12d888a79f32c6d23f26d6d644afe01a2369633e1aeec447d3830d3546076b | [safe trace](traces/failed-before-2.json.gz) |
| tight | on | 2 | d692d03ceb3d1e3e1b4f4041d405b8e117a630309e3bf341d6fb6ff9661f2886 | [safe trace](traces/tight-on-2.json.gz) |
| tight | off | 2 | 341b32651ca41e844d1254908f92d56a0a21c4b60b26e335a98a3a32b66b7e1e | [safe trace](traces/tight-off-2.json.gz) |
| tight | before | 2 | cbdd27e702671bfa2f159b9b57663a38b940880da62941fb4264ce2143f59775 | [safe trace](traces/tight-before-2.json.gz) |
| mixed | on | 2 | 907528a43f254402e3eb933028537c4e097f53a87de9fb12f8ce73de1d190c99 |  |
| mixed | off | 2 | 3a256b918f63bf50fe75fbe4b2b199ac7c350aa39609ae24ef808c7ff9e50935 | [safe trace](traces/mixed-off-2.json.gz) |
| mixed | before | 2 | b13b2adc7440baf05919f294a68ad13ab709f8944118538775c8ed7bff5f092c | [safe trace](traces/mixed-before-2.json.gz) |
| failed | on | 3 | 21cfcf0f183757a691a02900659b0273b2352287655f9f22212a1d5036061b51 |  |
| failed | off | 3 | 796ecc8ecea75776a81e432976dda0b4fb63174bb11e0043062558f5e9e42787 |  |
| failed | before | 3 | 7290c8c70e469b0d430547951873420ab4930c3a490501982b9e8900fefd0fcc | [safe trace](traces/failed-before-3.json.gz) |
| tight | on | 3 | fce066757d205ed53a452702f9519f37a3d3a244dac4795f969fb8b124812a8a | [safe trace](traces/tight-on-3.json.gz) |
| tight | off | 3 | 48daab0df8270d03567835bc9409423a671c27a05bf88394fa7d0f985bf62aed | [safe trace](traces/tight-off-3.json.gz) |
| tight | before | 3 | e14e0f1f07c8b2961dadb8e3254663c91c65d1d874e303ec20df4cbcbce86e50 | [safe trace](traces/tight-before-3.json.gz) |
| mixed | on | 3 | 17b64bd5036474b517876936abccef59793ccbfb0e6eebb158d9cbe5b0593e4a |  |
| mixed | off | 3 | ea3c568a276783df9ebc45324a53431e6523586d8102e9cdbbe469f4196059b2 |  |
| mixed | before | 3 | f2a516e6d1761e52a45c9a0f1cfad72fe7fd09eab5192836ddd7e804de086b02 | [safe trace](traces/mixed-before-3.json.gz) |
| failed | on | 4 | 31ea52c5e48077acf764f107207c6ef57252360448c52fc7f6b16ada15d3a1b6 |  |
| failed | off | 4 | b07601be8ee5d6025731f68b21a9f63a579c33c6effacd5134e9b34e0e005ad1 | [safe trace](traces/failed-off-4.json.gz) |
| failed | before | 4 | 3d8d866e17b524b53f8c15d00ae4fad7289e820bff593bfddcbf2950ff632be4 | [safe trace](traces/failed-before-4.json.gz) |
| tight | on | 4 | 4b01ce72bb30021c3231f9b604cb841e1a0a8e2b26559d3ddb084b066687850a | [safe trace](traces/tight-on-4.json.gz) |
| tight | off | 4 | e316b6379a09b767322ffce2c46625c0948d59620d681cba813ebc3ea63e5a7e | [safe trace](traces/tight-off-4.json.gz) |
| tight | before | 4 | 5a071962cb044f3b04c4caa42151327c52924d36d690b0d0bc4468422cbcb1fe | [safe trace](traces/tight-before-4.json.gz) |
| mixed | on | 4 | 14c1bb6241cd63c4e6eaa28682e63588037e01cb79cb736feb266ca55903ad66 |  |
| mixed | off | 4 | 791bce8b3113115c55f70516760db3f260da99f4b52f7781ac7ae31d08eace6d | [safe trace](traces/mixed-off-4.json.gz) |
| mixed | before | 4 | b213cba5a90ea7bb7bd0145cd62be5cee8f273085339b8b71ddbc377783b80c4 |  |
| failed | on | 5 | 27fbc752aa61273e1b4fbf9f9702dae94f51d2de6ab8d541ae89a239f2aac424 |  |
| failed | off | 5 | 44290971df6d8301e668a8269c2876375f3f4fdc9b44b23318e4b56b0fa1e27b | [safe trace](traces/failed-off-5.json.gz) |
| failed | before | 5 | d4a83c19dc375f50c90e8c933b2ffcfbc60d8dcb092ac310eef52dda43f5a52f | [safe trace](traces/failed-before-5.json.gz) |
| tight | on | 5 | d14789a2453d0edb9627f7c9429491f80275eb335c9808cb8436e34aed39431c | [safe trace](traces/tight-on-5.json.gz) |
| tight | off | 5 | f1454fc94b07bcc6261a067614a89d3956fae420929935ca13054485694b1f44 | [safe trace](traces/tight-off-5.json.gz) |
| tight | before | 5 | bdb2a25c3e172502e8388cc7d27f6613796ccf6fe4c1772a074bd61dba2b799f | [safe trace](traces/tight-before-5.json.gz) |
| mixed | on | 5 | c26982bf12daba94d3734056d415552d0d81b3cd32d0cdee62827ea69430ba9a |  |
| mixed | off | 5 | b3e0c554c13f661b7dd359f4d0df9c5b4e62cd4313a1c3279adfa94d436d0432 | [safe trace](traces/mixed-off-5.json.gz) |
| mixed | before | 5 | 8ae7d5a12061e4b462de4aa3c65c7ca932fde2bb145ce8ead765216e0d2201b3 | [safe trace](traces/mixed-before-5.json.gz) |
| failed | on | 6 | d573329da5cc9d08a9e5ebe2c593fa2f02fffad20d1b134cb53192b1d48b9d2e |  |
| failed | off | 6 | c5a72c23533138c49e197a32a75b0c1ae7b21f60491bede2fceb90ade4e04d4a | [safe trace](traces/failed-off-6.json.gz) |
| failed | before | 6 | 5fd3d14da9040e7affd7980b94a43af0a3acecc3c7ad5e0ef7984e1503609312 | [safe trace](traces/failed-before-6.json.gz) |
| tight | on | 6 | 84062437d36f145c4a8eb5774d718ca2413cf9535cb2a5cbd2ddc64e40e7a08d | [safe trace](traces/tight-on-6.json.gz) |
| tight | off | 6 | 4db2e4f5eb358cae6ed26e7309784734701daaf096ef6f92f29a332bbbf30166 | [safe trace](traces/tight-off-6.json.gz) |
| tight | before | 6 | 333d88d6ad31a4160e3f6a583da0cf6d515429358ea6e1cd14e83ed57d0e7b00 | [safe trace](traces/tight-before-6.json.gz) |
| mixed | on | 6 | a25a27ef351721d83e12bda76aa057f8e1e8b4be2652ac6a8479cd14f3269850 |  |
| mixed | off | 6 | 81638dc56191e043efe84de3a2731b8ab2b4fb55450b5bb0a76f71869a433993 |  |
| mixed | before | 6 | 7eae7be017d412542e237ee725d1ff356d8567230d4c63731faa8f774935d632 | [safe trace](traces/mixed-before-6.json.gz) |
| failed | on | 7 | b6536c0b03aa17d476b27692106925e7d8280b76dec80e6c16f6c6ffd40220f3 |  |
| failed | off | 7 | fb57ef79c5b3fefc07a927e0f277fabba8630ef0f0e0bf4e97ce37dfdcbf6359 |  |
| failed | before | 7 | 77468496d71445845d5d6d8fce6790caa04d4a1ff2dafef255af34e5a7972be0 | [safe trace](traces/failed-before-7.json.gz) |
| tight | on | 7 | 5e1f10bc33f3dc5444d1bab03e364fca40f4a9c6d76105d68bb6094f3970b650 | [safe trace](traces/tight-on-7.json.gz) |
| tight | off | 7 | 57a5c964ce5b6d72d8eb78703f7653cf839b8d8f45757e6926f18ab57fe7eb9f | [safe trace](traces/tight-off-7.json.gz) |
| tight | before | 7 | 8465e8123e06951870ba997b2edfb2cfbd8a21fc9b28e4f97f2ff4f512d25b88 | [safe trace](traces/tight-before-7.json.gz) |
| mixed | on | 7 | b14ff9d8224f28014fade63bc82d5331527776c353e1a123a17f957e4cc5daee |  |
| mixed | off | 7 | 0251d4a7a0ca30a07fdb4dc3b81ee912a88218f0d274f7fcec142baed3d1765d |  |
| mixed | before | 7 | 73f6d59c789e5129e263e33e99544eebe46cbc2f59f62f55ba3638dee19fcb74 | [safe trace](traces/mixed-before-7.json.gz) |
| failed | on | 8 | e194e976b633458151b9c22a89b1759662467464a10cec7673e370e15967df4a |  |
| failed | off | 8 | af913834fc63e272b606df0ab97a5e091c44bc2a77efd4199bce27a5d02bd5a8 |  |
| failed | before | 8 | d59a576644e2df2be82d252c81d8a3d4744baa52f5ba71f7f61a33ddf3f61dc3 |  |
| tight | on | 8 | 331939928f3842f174d0f942a456dad5bfef7adee0573ff42a9780eb4807e46a | [safe trace](traces/tight-on-8.json.gz) |
| tight | off | 8 | ced4e0d7cc0fdb76773baf9c650cfb24f06cd14dceb14bdf8a3e2990fc26f24c | [safe trace](traces/tight-off-8.json.gz) |
| tight | before | 8 | 48d2c48c69ef3e4341abace5cd1f37f04d9ee32d70d80c87d7e66a5480cb9e17 | [safe trace](traces/tight-before-8.json.gz) |
| mixed | on | 8 | 154587b735403df2d5b773722c706f84af8c905a41bb05a546b2891661dcfdd6 |  |
| mixed | off | 8 | 2abbbed18bc34fda128ace203521f24bf6f703d22666e6d3c4d4e6c7cbbcd3b1 | [safe trace](traces/mixed-off-8.json.gz) |
| mixed | before | 8 | e3bb5c9c6d40b25470819b6674fffb78afe42c2ac8d65b6fb88ca336e0aa6103 | [safe trace](traces/mixed-before-8.json.gz) |
| failed | on | 9 | eb6035a184dc937647a2ffa4e4b0cbf21e6aa499e12bcbcc05d98d2cb875704b |  |
| failed | off | 9 | 133948a2a17607eafe41246579ff88b4b5650c9df0bf19ac58b0022b7fed54a6 |  |
| failed | before | 9 | ccc845543bb563e6b3539fe34fa99718bef412478dc1c55456a32c4efd2a18ed |  |
| tight | on | 9 | 6da01b76b7348a073e85381984e7232fc217919cdfc8bab0fd1706c69905b76d | [safe trace](traces/tight-on-9.json.gz) |
| tight | off | 9 | 0f2b93c3fb62e6a457b890f9b8c831b92177b22ba035f9db1a5f6568aa3b656d | [safe trace](traces/tight-off-9.json.gz) |
| tight | before | 9 | 85ea30671a4b9ca0c0546a783c8ec23e7971d9dca8a4c9349778be633d18f78b | [safe trace](traces/tight-before-9.json.gz) |
| mixed | on | 9 | 2a07b188ca8eab836e80cebf5fd58607c2a7288725e11354069cb0419896a73c |  |
| mixed | off | 9 | ad232479ba3ef656fdb2e9208ce63f83b631183098f40ac46604194181f1396e |  |
| mixed | before | 9 | 8c673675f9701c7c148ebacc59627df1ae10f900335be097f8386117664cd1f6 | [safe trace](traces/mixed-before-9.json.gz) |
| failed | on | 10 | 911229500b2c8dc8080b5aa843eb3687f5beda31d656668bc95a667fc9816680 |  |
| failed | off | 10 | 5190d403df4634b0f8ecf3d4588e36439b4106d088f6cd70f9bc89def9c432ef | [safe trace](traces/failed-off-10.json.gz) |
| failed | before | 10 | 1d6bfca0e47fe71db6e35e9fd1ef75dad5f48b3d955410559f8e00da6167e063 | [safe trace](traces/failed-before-10.json.gz) |
| tight | on | 10 | 61efdd654933c90cd482062a8a6fd22ac12cb7f108e02697cc268b960a6fa98a | [safe trace](traces/tight-on-10.json.gz) |
| tight | off | 10 | 1a760757140a5c178e5c5f1fff3691e58d41d099c4170c511dfe4763cc8e7731 | [safe trace](traces/tight-off-10.json.gz) |
| tight | before | 10 | b1017cdb0bf2998dc67a8e68ef9d6d4257d3a902ffb682baaa3927a2d269f9df | [safe trace](traces/tight-before-10.json.gz) |
| mixed | on | 10 | a416b885f74d927f635e353a9871a762f10e8b39121b2266b28aca68db434f55 |  |
| mixed | off | 10 | 2ac7d209d48b7cd8197a6b7e16a233affe9429e63a8a922c61f30ef78804b812 | [safe trace](traces/mixed-off-10.json.gz) |
| mixed | before | 10 | 13a5332e718f2c00971f6c594735c2cc893756c3a1200edecf323fea1269392c | [safe trace](traces/mixed-before-10.json.gz) |

Source hashes identify the private original files; linked compressed traces contain only allowlisted numerical, Boolean and enumerated measurement fields. Unknown results remain unknown. Sound and healthy-link claims require their recorded evidence.

Manifest SHA-256 `9b40b330702e7c0299bc1983ba64602dbf2dde9ff39c773487a2329549fc9e07`; analysis SHA-256 `4feb21277b6dd0b08def78e5e5684ad4f45b540a1ad0bf522ee8e82785e50881`; metadata SHA-256 `f94cd2ed5e5b41dfa57d0e5387af9e05eb78c874265892efcbe3fe7db6cb23de`.
