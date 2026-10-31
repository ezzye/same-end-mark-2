# Controlled cross-network continuity qualification

The deployed playback-stability revision `a87f7413b0a0fed2ae036c6c7b89bd35fc8e99a8` passed a controlled three-public-address run on 31 October 2026. This record is scoped to actual `getDisplayMedia` capture of a generated canvas and 440 Hz tone on a Mac, with two disposable Linux Chrome viewers in separate AWS regions. It is not a physical-family-device, protected-content or full-event acceptance result.

The deployed application bundle SHA-256 was `988dcf5bc64714c83710ea6903df1dc980c526ad2c791935a4585cc72218710b`. The frozen qualification worktree matched it; test-only harness changes did not change the application. The Mac used Chrome 156.0.8078.74; both Linux viewers used Chrome 156.0.8078.79. The harness checked that the three public addresses differed and that the two remote regions differed, without publishing those addresses.

## Gate defined before the run

The previous harness could count any frame advance or nonzero audio signal as success, started its startup clock after joining, and reused an audio probe attached to the old player after Rejoin replaced that element. Those measurement weaknesses were corrected and independently reviewed before the run.

Require at least 180 seconds between first and last observations, at least fifty steady intervals, at least 90% healthy steady intervals, no unhealthy run or sampling gap over four seconds, and startup/rejoin recovery within thirty seconds. Each healthy interval needs at least five decoded frames per elapsed second, playhead advancement of at least 70% of wall time, decoded signal peak above 0.001 and a 440 Hz bin above -60 dB. These are continuity criteria, not a visual-quality rating.

The audio analyser uses 2,048-point FFT, zero smoothing and the nearest 440 Hz bin; signal peak is the maximum absolute time-domain sample. Every observation, transition and failure remains in the private report. Startup starts before Join. The new player receives a fresh probe after Rejoin, and the old audio context is closed. The host must remain joined, encoding and error-free; observed HTTP origins/paths must stay within the defined application/control routes. This request observation is not a cryptographic proof that valid control fields cannot carry covert data.

## Recorded results

| Measurement | eu-west-1 viewer | eu-central-1 viewer |
| --- | ---: | ---: |
| Actual observation span | 180.005 s | 180.003 s |
| Healthy steady intervals | 89 / 89 | 85 / 85 |
| Longest unhealthy steady run | 0 s | 0 s |
| Longest sampling gap | 2.022 s | 2.048 s |
| Join to first healthy observation | 7.270 s | 7.139 s |
| Rejoin to healthy observation | Not requested | 5.107 s |
| Total waiting events | 1 | 2 |
| Recorded application errors | 0 | 0 |
| Maximum encoded-object cache observed | 3,112,787 bytes | 2,349,144 bytes |

The west viewer continued observing healthy playback while the central viewer left and rejoined. The west viewer served four objects to another peer. Reported selected routes used server-reflexive or peer-reflexive candidates; no relay was observed. The source served 179 objects, recorded no application error or unexpected observed HTTP route, and completed Stop followed by Leave. The independent critic recomputed video, audio and health for all 179 comparable observations and confirmed the recorded gate.

Waiting-event counts include the transitions and were retained. A passing sampled continuity gate does not establish uninterrupted playback, physical speaker audibility, detailed sports-picture quality, sustained operation at the configured maximum bitrate or statistical superiority to Mark 1. The generated content compresses more easily than a complex live event. Two public cloud viewers also do not reproduce every pair of household NATs or mobile networks. No TURN, router change, CDN or HTTP programme-media fallback was introduced.

## Cleanup and evidence

The user approved an additional budget of up to $3 with a two-hour limit for the two temporary computers. Before termination, an independent process check found zero live Chrome and Node processes on each viewer. Subsequent AWS checks confirmed both instances terminated, both security groups and key pairs removed, and the private SSH key deleted; the provisioner's cleanup completed without warnings. Termination was verified within twenty minutes of launch. Billing actuals were not yet reconciled and are not inferred from the model-credit allowance.

Root disks were configured to delete on termination. Their individual volume IDs were not captured, so this is not a complete volume inventory. A separate check found no unattached 16 GiB volumes created in the test-launch window in either region.

Private, ignored evidence in the frozen operator worktree: `.local/network/qualified-a87f741.json`, `qualification-metrics.json`, `remote-process-cleanup.json`, `termination-receipt.json` and `residual-volume-audit.json`. These are not committed because operator state and access-bearing inputs must remain private. The test harness is reproducible in `apps/family-pilot/checks/network-matrix.mjs` and `network-participant.mjs`; creating nodes requires separate bounded authorization. Raw invitations, keys, SDP and addresses are not part of this public record.
