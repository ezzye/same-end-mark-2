# ADR-069: The room's writing, without labels

Date: 2026-11-16
Status: Accepted (owner decision, goal "Open, easy, useful, entertaining")

## Context

Every post, caption and transcript carried a notice: "· AI", "AI can be wrong, even with exact quotes", "may
mishear", "Provider: DeepSeek", "(uncertain)", and exported text carried a line saying it came from an AI post. The
owner's decision: the writing is the room's, readers judge it on its quality, and repeating a caveat on every item is
confusing and off-putting. No notice about how the text is made is shown with the writing or anywhere on the page for
readers. Same End is a tool for sharing, owned by Unsigned Media Ltd, and the page already says so.

## Decision

1. Posts show their kind (Key moment, Update, Correction, Explainer) or "Live text". No "AI" badge, no caveat line,
   no provider line. Source quotes and offsets stay available under "Source quotes".
2. Clip captions, transcripts and the score line lose their uncertainty wording. An explainer still says it is
   general background, not taken from the broadcast, because that is about the content, not about how it was made.
3. Exported and shared text is the words and the room link. The origin line names only who shared the media.
4. The score line a post carries is written plainly ("Score on screen: ESP 0–1 ENG (34:12)."). Older labelled forms
   already in a room are still recognised.
5. What does not change: the sharer's own settings still say, before sharing, that transcript text is sent to the
   external DeepSeek service and what is never sent. That is a statement to the sharer about where their data goes,
   not a label on the writing, and removing it is a separate decision for the owner.

## Consequences

- Readers can no longer tell from the page that the text is machine-written. The owner accepts this.
- ADR-059/060's "the disclosure always leaves with the text" is superseded.


**Safety revision, not released:** ADR-068 now adds the score as a signed sentence which identifies the scoreboard and sample time. Older labelled and plain score lines remain readable.
