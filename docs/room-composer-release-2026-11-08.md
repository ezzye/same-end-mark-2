# Persistent room composer — implementation and release record

Status: implementation and targeted qualification in progress. This record does not yet claim publication.

## Current baseline and change

The review checked source main `ddac0d8ce501865b1d23ceb28ee28d4875254cb3` and publishing ref `fdce4c90f145945e3da6290ebd096e24627ed97d`. The live manifest still selected `/app-da683119f19ab831.js`. The photographic redesign and newest-first release are already deployed. The other open PRs are held signal-batching/commentary experiments; they are outside this composer change.

The previous composer followed the entire timeline. This candidate keeps the same controls mounted above the stream, sticking beside it in a desktop column and above it on mobile. It also separates focused pinned-editor geometry from the passage/player being preserved. See [ADR-044](decisions/044-persistent-room-composer.md).

## Qualification

Focused source/type/build checks pass; exact final counts and native results follow the frozen candidate. The targeted browser gate uses the retained exact Chrome for Testing 157.0.8103.38 ARM64 archive, actual production CSS/components, generated local picture/tone and separate real local-peer chat. CI loopback/mDNS flags qualify only that declared local configuration. Programme capture and paid provider work are not part of this layout gate.

Independent review found a reader-priority issue: a pinned editor initially preferred incidental visible media even after deliberate reading input. The correction retains the existing reader/following gate. The counterexample and final result must remain recorded.

| Evidence | State |
| --- | --- |
| Final source and app digest | Pending |
| Applicable source/types/build/doc checks | Pending final run |
| Native desktop/mobile composer and content anchors | Pending |
| Separate source/design/Editor review | In progress |
| PR/merge and static publication | Pending |
| Public assets and ordinary room trial | Pending |

## Release and rollback

Publish only the frontend after the scoped checks and review. Keep exact current origins, CSP, pinned fonts/photos/speech assets and previous fingerprinted scripts. Use expected-head leases for source and static publishing refs; no AWS/service/provider changes are needed. Retain exact published hashes, Pages result and a normal public private-room frontend trial. Restore the prior index/manifest with a new non-force commit if rollback is required.

The broader capture qualification limits from the [newest-first release](newest-first-release-2026-11-08.md) remain open. Physical phones/keyboards, separate networks, human listening and full-event acceptance are separate claims.

## First CI attempt retained

[Run 42518678067](https://github.com/ezzye/same-end-mark-2/actions/runs/42518678067), source `3e530a9e04892e7cea1f8055ef57f1e13aa1eeee`, passed type/build and 306 standard checks; three static-packaging checks failed because the test runner had not prepared the pinned speech-model parts. The native stage was not reached. The workflow now runs the existing checksum-pinned model preparation before building. No test predicate, application limit or browser/resource guard changed; the failed result remains retained.
