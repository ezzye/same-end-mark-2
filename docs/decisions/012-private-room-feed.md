# ADR-012: private room feed and staged clip-and-chat

Status: implementation candidate; release and owner acceptance pending.

The owner prioritised clip-and-chat over clubs and calendars on 3 November. Their later report that the cast tested better is an owner observation, not a diagnosis or a complete device/network qualification.

The first slice is ephemeral plain-text chat between current room peers. A coordinator may carry the optional `roomChatVersion: 1` capability, never display names or message bodies. For a ticketed connection the capability is bound to the reserved member and authentication. Old clients omit it and can continue media without a chat channel. Both peers must advertise it before a reliable ordered chat channel is created on the existing peer connection; in the sound-priority profile this is the audio connection only. TURN-assisted encrypted peer links are still peer-to-peer, but are not direct routes. Chat and media share SCTP and physical bandwidth; bounded chat messages, rate and buffers reduce contention without guaranteeing isolation.

The display name is optional and self-chosen; it is not proof of identity. The link and current membership determine the sender and host role. Text is rendered as text, not interpreted as markup or links. A send snapshots ready connections, and the interface distinguishes queued recipients from application acceptance. Acceptance is not a read receipt. No retry to later joiners occurs. Memory is bounded and local, with same-room rejoin handoff; leaving or changing rooms clears it. Forwarding preference does not govern chat.

Later work is a separate design and requires fresh validation: short clip cards (owner suggested up to three minutes within five minutes), captions and selective catch-up with explicit on-demand retrieval; laptop temporary copies only with clear opt-in, quota, expiry and deletion; and any AI-derived text only after separate consent, source disclosure, privacy and provider/cost review. No clip media, disk storage, captions or AI transfer is implemented by this text slice. Programme media remains peer-to-peer without an HTTP origin or CDN.

## Candidate verification

Type checking, build, 425 independent unit checks and 49 coordinator/authority checks passed. The broader 87-entry stability suite was not rerun in full. Independent adversarial review challenged capability immutability/mixed versions, sender role, UTF-8 allocation bounds, application receipts, partial delivery and memory/session lifecycle; identified findings were fixed.

Four native setup/diagnostic attempts are retained as failures. Modern viewers played, while the old-page fixture failed before a fourth socket upgrade reached the local coordinator. The corrected test serves pinned 9c255ed legacy JavaScript directly from its owned server, with only the legacy markup script path rewritten, instead of browser request interception. No production source change was needed for that setup repair.

The final controlled native run passed both ordinary and preview profiles using four isolated Chrome contexts on one Mac: host and two updated viewers exchanged text while the prior-version viewer kept playing without a chat channel. It exercised application acceptance, withheld-ACK unknown status, one-of-two partial queueing, literal text and role labels, Pause, chat after source Stop, manual same-room Rejoin retention, explicit Leave clearing and no history replay. No synthetic text markers were observed in inspected WebSocket strings in either direction or HTTP URL/request bodies; this is bounded observation, not a proof against all content or infrastructure. A single emulated phone viewport had no horizontal overflow. Inputs stayed unchanged and owned browser cleanup completed normally.

This is not physical Android/Windows/MacBook, separate-network, audibility, automatic recovery or full-event qualification. The subsequent public release smoke checks real ticketed capability and text exchange with advancing generated media; its evidence is pending. Clip/disk/AI functionality remains outside this release.
