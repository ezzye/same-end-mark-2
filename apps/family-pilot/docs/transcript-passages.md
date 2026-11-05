# Transcript passages

The room continues to receive, authenticate, retain and correct each v1 transcript excerpt independently. The timeline may display several successive excerpts in a single passage without changing those records or the evidence used by AI commentary. Each excerpt keeps its own time range, full text and host correction control.

A multi-excerpt passage has at most 12 members and spans at most 60 seconds. A single accepted excerpt is always shown in full, even if it exceeds that span. New excerpts join only when room and source key match, offsets advance without overlap, and the gap is at most ten seconds. Each positive gap is labelled “No excerpt for” its approximate duration; this does not claim silence. A larger gap, backward offset, overlap, source change or room change starts a new passage. Chat and media arrivals do not force a split. The underlying transcript store and presentation retain at most 200 excerpt references.

V1 offsets do not identify a capture epoch or attest complete speech. The interface therefore labels these as automatic audio excerpts and warns that speech may be missing or wrong and offsets can restart. A group does not assert continuous audio, a match event, or a link between excerpts beyond their local presentation order.
