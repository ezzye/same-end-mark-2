# Transcript passages

The room continues to receive, authenticate, retain and correct each v1 transcript excerpt independently. The timeline may display several successive excerpts in a single passage without changing those records or the evidence used by AI commentary. Each excerpt keeps its own time range, full text and host correction control.

A complete multi-excerpt passage has at most four members and spans at most 90 seconds. An unfinished passage may retain up to 32 members within that span while awaiting a sentence ending. New excerpts join only when room and source key match, offsets advance without overlap, and the gap is at most ten seconds. Positive gaps remain available in the transcript details; they do not claim silence. A larger gap, backward offset, overlap, source change or room change starts another passage. An unfinished phrase can continue across chat or media arrivals; a completed passage can close at an intervening item. The underlying transcript store and presentation retain at most 200 excerpt references.

Only complete sentence text enters the main stream. The separate optional fragments disclosure retains unfinished words and their correction controls. Punctuation is a presentation cue, not proof that recognition is correct or that the speech is complete.

## Consecutive text in the visible stream

Consecutive visible transcript, AI commentary and chat entries share one reading surface. Newer blocks remain above older blocks, while entries within a text block follow their original discovery order from top to bottom. A paragraph boundary or the four-member transcript limit does not reverse the reading order. The presentation retains each entry's source label, speaker, signature, corrections and evidence; AI interpretation never becomes literal transcript text.

An announced media item that cannot yet be shown does not divide visible text. Usable media divides the text into separate blocks. Only text rows may change position: a media subtree is not moved or replaced, and a focused text row can defer regrouping. Existing scroll, player and composer anchors remain authoritative. The existing source-store limits bound the number of rows; text is not repeatedly rebatch-split at an arbitrary row count.

New words may arrive below a reader inside the current block. The new-item notice therefore has direction-neutral wording. While a reader, player or editor holds position, a new visible entry or appended transcript member can be counted without moving that position. An application-owned layout change does not clear the notice. A later user scroll observing the item, or an explicit Back to latest action, can clear it. This local presentation notice is not a read receipt. Back to latest returns to the beginning of the newest block and does not change the audio cursor or playback intent.

V1 offsets do not identify a capture epoch or attest complete speech. The interface therefore labels these as automatic audio excerpts and warns that speech may be missing or wrong and offsets can restart. A group does not assert continuous audio, a match event, or a link between excerpts beyond their local presentation order.
