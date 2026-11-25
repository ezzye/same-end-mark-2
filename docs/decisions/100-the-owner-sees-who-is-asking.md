# ADR-100 · The owner sees who is asking to join

24 November 2026. Requests to join were shown only inside Room settings, so an owner who did not look there never saw them. The owner's cards and buttons had no test.

## Decision

- When anyone is waiting, the room shows a button under its name: "1 person is asking to join". Pressing it opens Room settings at **People asking to join**. It goes when nobody is waiting or the owner leaves.
- Each request is a card: name, note, and its state in plain words (Waiting for you, Let in, Declined). A waiting card has **Let them in here**, **Decline**, and **Send them the link**.
- The list and the count redraw as soon as an answer is accepted, without waiting for the ten-second check.
- The cards carry their own colours, so they read the same inside Room settings in any theme.

The count comes from the existing review endpoint, polled every ten seconds while the tab is visible. Accepted answers render the coordinator response immediately. Decisions are sent in order, and both buttons stay disabled while an answer is queued or sending. Older polls and responses from a previous room session cannot replace an accepted answer or repopulate the cards after leaving.

The room and lasting-page setup forms let the host choose **Anyone can join** or **People ask me first** when showing a room on Home. The same setting is editable in **Room access**. This controls admission from the directory. Member and post links keep their own settings. While the current coordinator cannot reveal the saved choice for an away room, the form requires an explicit choice before it writes.

## Code

`src/join-requests.ts` holds the cards, their words and the count. `room-directory.ts` fetches and reports through a `requestsChanged` option; `app.ts` shows the notice.

## Verification

`checks/join-requests.test.mjs`: the cards and which can be answered; Let them in and Decline send the answer, say what happened, and recover from a failure; through the real directory module, the owner is told the count, the answer goes to the coordinator with the host's credentials, the count follows, and leaving clears it. The notice and cards were rendered in headless Chromium.

The real-browser check is `checks/join-requests-browser.mjs`. It drives two independent Chrome processes through Home, requests, approval, deliberate entry, two-way chat and decline. It also checks the notice and cards at phone width in light and dark themes. Its local mode checks retry after a failed answer. Published mode requires the exact source commit and cleans up only the synthetic page created by that run.
