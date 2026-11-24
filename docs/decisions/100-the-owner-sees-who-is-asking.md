# ADR-100 · The owner sees who is asking to join

24 November 2026. Requests to join were shown only inside Room settings, so an owner who did not look there never saw them. The owner's cards and buttons had no test.

## Decision

- When anyone is waiting, the room shows a button under its name: "1 person is asking to join". Pressing it opens Room settings at **People asking to join**. It goes when nobody is waiting or the owner leaves.
- Each request is a card: name, note, and its state in plain words (Waiting for you, Let in, Declined). A waiting card has **Let them in here**, **Decline**, and **Send them the link**.
- The list and the count redraw as soon as an answer is accepted, without waiting for the ten-second check.
- The cards carry their own colours, so they read the same inside Room settings in any theme.

Nothing changes for the person asking, and nothing changes at the gateway. The count comes from the review the owner's page already made every ten seconds while its tab is visible.

## Code

`src/join-requests.ts` holds the cards, their words and the count. `room-directory.ts` fetches and reports through a `requestsChanged` option; `app.ts` shows the notice.

## Verification

`checks/join-requests.test.mjs`: the cards and which can be answered; Let them in and Decline send the answer, say what happened, and recover from a failure; through the real directory module, the owner is told the count, the answer goes to the coordinator with the host's credentials, the count follows, and leaving clears it. The notice and cards were rendered in headless Chromium.

Not checked: two real browsers, one asking and one answering; the notice inside the full room page.
