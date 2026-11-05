# Fractional video-edge following correction

The running generated-media study of runtime `82acefd` showed later video frames advancing far below the sharing laptop's viewport. Both viewer contexts continued visible playback. The host interaction trace contained setup controls and subsequent layout scrolls, without recorded post-start wheel, touch or navigation-key actions. At about 142 seconds one player rectangle ended at 900.453125 CSS pixels in a 900-pixel viewport. The scroll handler previously treated any overflow as deliberate reading intent and disabled following.

That trace suggests a fractional-layout trigger but does not prove it: a matching own-scroll marker may have consumed that particular event. A later layout event with the player already far below the viewport is another possible ordering. The observed host issue remains open until an actual native replay verifies the correction.

The candidate allows one CSS pixel of viewport-edge rounding before an otherwise unrecognised scroll cancels following. Explicit wheel, touch, navigation keys, typing and reading continue to preserve user intent. A larger unrecognised or assistive-technology scroll still stops automatic navigation. This does not force scrolling while a person reads.

Two new reproduction cases failed on the previous source and pass after the candidate change: an unowned layout scroll with a -0.125-pixel top edge, and a +0.453125-pixel bottom overflow, followed by a new clip. Owned-scroll controls, larger overflows and wheel/touch/key controls pass. All twelve focused stage checks pass.

Native acceptance is pending: replay the normal host ASR/commentary/card sequence for at least five minutes with the actual rendered video and changing pixels measured at the host as well as both viewers. Require recurring host visibility after the previously observed failure time, and confirm deliberate reading and explicit return to the playing clip still work. Do not call the observed host issue fixed, merge/deploy this candidate, or infer physical-device acceptance from the model tests alone.
