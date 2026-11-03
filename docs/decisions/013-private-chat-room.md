# ADR-013: start a private chat room

Status: implementation candidate; deployment, physical-device use and owner acceptance require separate evidence.

The owner reported that the recent cast worked much better and that chat worked, including a four-participant Android screenshot. This is a narrow personal report, not a diagnosis or a general device/network qualification. No screenshot, names or message contents are reproduced here.

A host can start a private text room without capture. The immutable `semk2-room/1` profile is bound to the source identity, room creation, invitation, ticket, authentication and welcome. Chat version 1 is required. A service advertises the profile separately; older casting formats remain valid, while older clients reject the new invitation mode. The owner key remains required outside local test mode. Text and application acknowledgements use the existing peer connection and bounded in-memory room feed; the normal engine may allocate unused object-channel slots, but chat rooms do not start capture, publisher, playout, media heads or media objects. The coordinator rejects heads. TURN-assisted encrypted links are peer-to-peer, though a TURN route is not direct.

Viewer recovery retains the invitation and forwarding choice. The existing three-attempt bound is reset by a valid new text or acknowledgement, not by a connected socket or imagined frames. An empty room does not consume retry attempts for lacking a peer. Explicit Leave clears local feed; same-invitation rejoin keeps it on that device only. A host whose coordinator connection is interrupted must leave and start a new room. Existing expiry and peer-disconnect semantics remain in force.

A chat room does not yet start a screen share. A new cast can be started from the welcome screen. Clip selection, temporary disk copies and AI notes require later design and review; none is included here. Browser checks, release evidence and actual family use are recorded separately and must not be inferred from this decision.

Chat rooms send a metadata-only coordinator ping every four minutes while their authenticated socket remains open, including during quiet conversation. This uses the existing ping/pong operation and carries no participant content. API Gateway may close WebSocket connections at its two-hour maximum; this does not extend that limit. If a host loses the coordinator connection, they must leave and start a new room with a new invitation. Actual whole-event reliability remains unqualified.

## Candidate verification

Type checking, build, 437 independent unit checks and 51 coordinator/authority checks passed. The broader 89-entry native stability suite was not rerun in full. The separate adversarial critic challenged profile binding, capture-free capability checks, chat and socket recovery races, host guidance and keepalive lifecycle; identified findings were fixed.

A native three-context Chrome test on one Mac passed with screen/microphone capture, MediaSource/ManagedMediaSource, audio context, encoders and decoders disabled. All three contexts recorded zero capture calls, media objects, BitTorrent payload bytes, media heads and attached media. It exercised real chat acceptance, manual Rejoin, viewer socket replacement, chat-channel closure while the peer connections stayed connected, forwarding-off participation, continued chat after creator Leave, explicit Leave clearing and no history replay. Both WebSocket directions and HTTP URL/request bodies were checked for a synthetic text marker. Inputs stayed unchanged and owned browser cleanup succeeded. These are bounded observations, not a general privacy proof.

The fixture accelerated only the four-minute keepalive interval to three seconds and observed actual ping/pong, no stale-socket sends after replacement and no sends after Leave. This proves wiring and cleanup, not real ten-minute or two-hour endurance. [AWS WebSocket quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-execution-service-websocket-limits-table.html) specify the idle and maximum connection limits.

The unchanged mixed-version native regression also passed ordinary and sound-priority casts with chat and a previous-version viewer. Scope remains generated media/text on one Mac; physical family-device, separate-network and whole-event acceptance are distinct. Exact merged deployment and public checks remain pending at candidate freeze. Clip capture, temporary disk copies and AI remain later features.

## Ticketed viewer reconnect correction

Four public test attempts were retained during initial release verification. The first two stopped before useful assertions because the fixture treated a room status label as completed viewer startup; the corrected fixture waits for the visible viewer panel. Later attempts reached actual chat exchange but failed manual rejoin before chat readiness. These failures are not erased by a later successful run.

The cloud adapter intentionally rejects a stale reconnect ticket if the prior viewer disconnects between ticket issue and claim. That server invariant and its regression test are unchanged. A ticketed viewer now obtains at most one fresh ticket when its WebSocket handshake fails before opening. It preserves the invitation, immutable profile, forwarding choice, viewer session key and local feed. Host attempts, HTTP denials, post-open failures and protocol errors do not receive this retry. Cancellation, Leave or a changed session prevents it; old socket callbacks and outgoing work are detached. The existing outer recovery limit remains bounded.

Six actual-handler tests cover the replacement ticket, preserved state, late callbacks, cancellation, HTTP denial, post-open failures and retry exhaustion. A fresh native no-media integration run passed after this correction. The observed public failure is consistent with the ticket/disconnect race; its exact cause has not been uniquely proven. A corrected deployed run remains the release gate.
