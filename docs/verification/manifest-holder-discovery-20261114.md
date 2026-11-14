# New receiver discovery by manifest

A phone or laptop that has a signed clip description can ask the room coordinator which current peers offered its exact manifest hash. It confirms the offer with the suggested peer. Publication authority, WebRTC transfer and media verification continue through the existing paths.

On 14 November 2026, fresh Chrome contexts on one Mac joined the same private fixture room in alternating baseline and lookup arms. Each measured pair requested the same signed target through the normal Join, Get and Play controls. Timings start at Join. Discovery requires the correct peer offer for the signed manifest. Ready requires a complete local copy and an enabled, visible Play action. The local test coordinator used a private, temporary real DynamoDB table in eu-west-1. Browser media used WebRTC. Both arms used the same app with only the receiver lookup switched on or off in test mode.

| Requested clip | Peer discovery (s) | Lookup discovery (s) | Peer ready (s) | Lookup ready (s) | Median paired saving (s) | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Only post | 1.41 | 1.31 | 13.53 | 13.32 | +0.13 | 5/6 |
| Oldest of eight | 3.28 | 3.42 | 14.84 | 14.98 | -0.11 | 2/6 |
| Newest of eight | 3.36 | 1.41 | 15.28 | 13.40 | +1.98 | 6/6 |
| Newest, forwarding viewer only | 3.42 | 1.37 | 15.55 | 13.58 | +1.86 | 3/3 |

The main matrix used one warm-up pair plus six measured pairs for each of three scenarios. Its injected directory called the DynamoDB SDK for holder inventory and lookup. Authentication, signalling and rate checks ran in the local coordinator. This setup isolates the discovery mechanism and omits some production coordinator round trips. The follow-up used the current integrated client and the production AWS adapter for holder messages, with synthetic authenticated member records in the isolated table. API Gateway, Lambda, household network delays and cold starts were outside both measurements.

After the publisher left, a forwarding viewer held the complete video and another connected viewer held zero media bytes. On three fresh receiver pairs the production coordinator code returned the right holder, its direct peer confirmation was observed, and the video became playable in a median 13.58 s versus 15.55 s with peer announcements. The median within-pair saving was 1.86 s.

All measured runs verified the requested manifest over WebRTC, its digest and all 16 media object digests in the approximately 985 kB generated H.264/AAC fixture. Warm-up runs exercised explicit Play and decoded advancing frames. An early harness run interrupted to improve playback assertions and a preflight path mismatch were excluded. All final measured attempts are included. Opposite signs across scenarios matter: for the newest post the signed card is available while the holder is still announcing older cards; for an older post, the ordinary inventory can arrive first.

The feature uses the existing room table. It is enabled when the coordinator is configured with `PILOT_HOLDER_LOOKUP=1`. The browser continues listening to ordinary peer offers when lookup has no candidates, a peer disconnects, or the backend is unavailable.
