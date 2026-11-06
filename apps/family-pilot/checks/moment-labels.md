# Related moment labels

Video, audio, picture and replay cards use a shared clip reference. Recognised automatic caption formats display “Screen clip · first shared” followed by the clip publication time in the viewer’s locale. Picture cards also show their signed frame offset in seconds into that video, outside closed details. Accessible control names and picture alternatives use the same reference.

Manual captions stay literal in card headings; accessible controls append the first-shared time. Signed originals, sampled-audio AI descriptions and their uncertainty labels remain unchanged. The implementation only changes presentation and makes no additional media or AI request. Keyed updates keep players, buttons and focus in place.

First shared is supplied by the sharer. It is neither a verified capture time nor a match clock, and clocks can be wrong. These labels help identify moments; they are not unique identifiers: two clips first shared within the same displayed second can have the same label, and offsets rounded to 0.1 seconds can coincide. As before, a manually supplied caption exactly matching the generated format cannot be distinguished by format alone; the original remains available in details.

## Evidence required

- A red baseline against unchanged production must show indistinguishable same-caption clips.
- Unit checks cover strict generated-format recognition, manual literals, malformed dates, no event claim from audio hints, cross-media references, frame offsets, same-second collisions, late parent updates and retained focus/actions.
- The existing automatic capture test must still demonstrate actual peer-delivered moving video and decoded sound, longer clips, real director dwell, reader and composer stability, with caption uncertainty retained. Its caption helper additionally checks matching moment labels and both picture offsets.
- Public archived-football qualification remains a one-Mac capture and peer test with generated narration; it cannot prove noisy live-broadcast recognition, physical speakers, family networks, full-match resources or owner enjoyment.
