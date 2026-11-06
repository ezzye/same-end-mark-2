# Repetitive speech review

The local heuristic marks three non-overlapping occurrences of an identical eight-word phrase in at least 90 characters as needing review. Genuine chants and repeated speech can occur, and a warning does not establish an error or verify the underlying facts. The original words remain in a closed disclosure; the host may edit or confirm them. Confirmation records a host revision, not independent verification.

A new marked transcript uses signed `semk2-transcript/2` with the `repetitive-speech` concern, including when the original recognition window is split. A correction or confirmation is a normal signed v1 revision. Existing v1 frames and their signature format are unchanged. Older v1-only clients safely ignore v2 entries and therefore do not show those marked entries; a supported v1 correction can subsequently be received. For old unmarked v1 originals, clients apply the heuristic to each entry, but cannot reconstruct original recognition-window boundaries across old splits.

Marked or locally detected repetitive original text is held from automatic commentary and moment cues; concerned clip audio windows are held from AI clip descriptions. These are local restrictions in the current app. An already transmitted request cannot be recalled. No recognition model, transport of media, or provider policy is changed.
