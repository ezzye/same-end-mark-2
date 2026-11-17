# ADR-071: The message box stays in reach on a phone

Date: 2026-11-16
Status: Accepted (goal "Open, easy, useful, entertaining": the first minute)

## Context

Below 920 px the composer was `position:static` at the top of the feed. A newcomer who follows a link to a post lands
part-way down the feed, with the message box scrolled off the top (measured: 151 px above a 390 x 700 screen).

## Decision

Below 920 px the composer is sticky at the top of the screen as one compact row (message and Post, about 80 px). The
"Conversation" heading is not shown there, and the optional name field opens beneath the row while the person is
writing. Wider screens are unchanged. Two diagnostic paragraphs under "Connection and transfers" are rewritten in
plain words.

## Checked

`checks/editor-share-newcomer-browser.mjs`: a Firefox newcomer at 390 x 700 lands on the shared post, the message box
and Post are on screen without scrolling, and a message sent from there reaches the sharer.

## Not done

- "N chat connections ready" and similar status lines are relied on by about fifty browser checks that need real
  Chrome capture; rewording them belongs with a run of those checks on the Mac.

## Follow-up on 17 November

On iOS 26.5 Safari a new post could move the card being read below the software keyboard while the draft and insertion point survived. Same End now compensates from the recorded absolute document position when a new row shifts the reading anchor. See the [matched keyboard and incoming-post trial](../verification/iphone-room-composer-20261117.md).

The early layout exposed source settings to guests. The [viewer and sharer control check](../verification/viewer-sharing-controls-20261117.md) follows a member from viewing through approval and withdrawal, including the browser capability check and the settings shown before capture.
