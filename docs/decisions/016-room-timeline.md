# ADR-016: local room timeline

Status: implementation candidate; independent review, browser checks, deployment and owner acceptance are separate gates.

The owner reported that clips and temporary browser storage work and requested a single scrolling room conversation before optional regular clip rounds. This is a narrow owner report, not whole-device or long-event qualification.

Accepted text and verified clip cards appear together in the order this device first adds them. This is a local presentation order, not a globally synchronized conversation clock or programme timeline. A disk-restored card enters at local restoration, without inventing an earlier position. The existing feed and clip catalog remain authoritative and retain their existing limits: 200 text entries and 12 clip cards. The timeline uses local text-entry identities, so two participants can use the same message ID without collapsing their messages. Clip and text identities have separate namespaces.

Receipts and peer availability update existing rows without moving them or rebuilding their controls. Receipts describe queued, accepted and unknown connections, not read receipts. Clip cards never fetch or play automatically: Get, Skip and Play remain explicit. The scrolling list follows new entries when the reader is near the bottom; otherwise it preserves a surviving visible anchor. Go to latest is available by keyboard. When an expired or evicted focused item disappears, focus moves to that control; Leave moves focus out of the closed session. A separate short live announcement reports newly added messages or clips without repeating receipt or availability updates. Actual screen-reader behavior requires its own verification.

Same-invitation Rejoin retains local timeline order and draft, while explicit Leave or a different room clears it. Clip expiry removes its row. Text history and timeline order are not persisted; optional signed clip storage remains governed by ADR-015. Chat continues in ordinary and sound-priority casts, and older peers retain their existing capability behavior. This presentation change adds no protocol, automatic clip retrieval, AI, scheduled capture or cloud media.

The next proposed stage is optional regular clip rounds. It must not begin before this timeline passes its own review and release gates. Rooms remain limited to eight participants; controlled one-Mac tests do not prove physical-device, separate-network, accessibility-technology or full-event acceptance.
