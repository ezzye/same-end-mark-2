# ADR-102 · "Could not be sent" becomes "trouble reaching someone", and only when it is true

24 November 2026. Owner report: the room being shared often shows "Some queued room updates were superseded or could not be sent. Check the connection and try again." There is nothing to check and nothing to try.

## What the message was

Small room updates (transcript lines, positions, post lists, file offers) go to each person through a paced queue: at most 64 waiting per person, about 15 a second, each dropped if still unsent after ten seconds. The page raised that error for every drop, and nothing ever cleared it, so one drop left it on screen for the rest of the session.

Drops are ordinary and recover without the owner:

- A newcomer being caught up, or a burst of posts, puts more than 64 updates in one person's queue.
- A person's connection is busy with a file, or their tab is in the background, so updates wait past ten seconds.
- Each part of the room that queued an update already sends it again, and a chat post that was dropped is marked on the post itself with its own retry.

## Decision

A single dropped update shows nothing. The queue now reports who an update was for and when anything reaches that person again (`onFailure(reason, peer)`, `onDelivered(peer)`). `src/reach-notice.ts` keeps a run of failures per person:

- If nothing at all has reached a person for 20 seconds, the room shows, under its name: "Having trouble reaching 1 person. Their page may be asleep or on a weak connection. Updates will resume by themselves."
- The line goes as soon as anything reaches them, or they leave, or the owner leaves the room.
- A failure more than a minute after the last one starts a new run.

No Reconnect button was added. A person who cannot be reached is nearly always asleep or offline, and reconnecting the owner's room would break every other person's connection without helping that one. The room's own reconnection (ADR-089, ADR-094) is unchanged.

The queue's limits are unchanged; they protect a slow connection from being flooded.

## Verification

`checks/reach-notice.test.mjs` drives the real queue on a controlled clock. A catch-up burst of 80 updates and a connection blocked eleven seconds in every twelve both reproduce the old error and now show nothing. A person unreachable throughout is named after 20 seconds and the line clears on the first update that gets through. Counts, leaving and a fresh start after a quiet spell are covered.

Not checked: a real room. Which of the causes above the owner was hitting is not known; the page keeps the last reason in its diagnostics (`transferQueueFailure`) but there are no logs from the sessions.
