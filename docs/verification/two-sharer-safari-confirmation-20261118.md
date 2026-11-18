# Two video sharers on iPhone Safari 26.5

The receiver was stock Safari in a fresh iOS 26.5 simulator on the test Mac. It opened the published Same End frontend and followed an ordinary link to an unlisted room. Two isolated publisher profiles used the app’s real signing, publisher approval and peer delivery paths. A test hook supplied distinguishable generated H.264/AAC clips to the publishers. This trial exercises receiving on mobile Safari. It does not measure tab capture, cellular transport or sound from a physical iPhone speaker.

The declared playback checks were two supported, signed clips from separate sources, a visible author on each card, no playback before a deliberate Play and matching moving pictures for both selections. For switching, two pauses had to be at least eight seconds apart. Each return had to start between 0.4 seconds before and two seconds after its own bookmark. A separate departure check required a message from the remaining participant. A further check looked for a new signed media post from the surviving publisher.

## What happened on the previous release

The published app began `2ffcca79f254eecf`. The first trial stopped in simulator setup and the second stopped while setting up the publisher room. A third reached the two peer connections. The granted sharer's post operation then reported “Publisher post was not confirmed”.

The fourth trial recorded a successful coordinator acknowledgement and change notification, followed by the same error on the publisher. A later authenticated index contained the signed post. The receiver could see both source cards with their respective author labels and had made no playback attempt before a selection. The test preserved that failed ordinary confirmation separately from the later index observation.

One native touch in this trial was aimed at Get video. The trusted click landed on Play video for the same post after its state had changed. The clip decoded, but this touch supplied no evidence that a viewer had deliberately chosen Play. Pointer-down timing was not captured for that touch. A survivor message subsequently reached Safari after the other publisher left.

A fifth trial again recorded the confirmation error. This time the remaining publisher created a new eight-second video after departure. Its fresh signed card reached Safari without starting the player. The test harness received an unexpected Boolean from Safari's inspector before the two intended Play actions and could not establish either playback result in that run.

## Publication timing

A deterministic test reproduced the failure against the previous source. It held an ancillary index request open after the post index had been read at revision zero. The coordinator accepted the new signed post at revision one. The publisher joined the outstanding refresh and looked for the post in the older snapshot. A coordinator acknowledgement and a fresh read confirming the exact signed card are both required. A later read can confirm the same write without uploading the post again.

On the sixth trial, the publisher trace recorded exactly one write. The coordinator acknowledged it 0.703 seconds later. The primary index read had started over five seconds before the write. Another index was in flight at acknowledgement and the client rejected the post without reading the primary index again. The later authenticated entry and source signature matched. This trace and the deterministic stale-snapshot test identified the client-side cause.

## Playing both sources on the preceding app

Safari 26.5 received both posts, showed the owner and contributor labels, and stayed paused before Play. Separate trusted Play taps advanced the expected 320 × 180 pictures. The first was red and the second blue. The owner’s post was paused at 4.102 seconds and the contributor’s at 12.718 seconds. Each resumed at its own saved time in the open Safari session and showed more frames. The contributor left through the room control. The owner then posted a fresh signed eight-second video and a chat message. Both arrived on Safari, which made no new playback attempt on their arrival. The test revoked its link, checked the room was unlisted and removed its own browser and simulator.

The optional process-restart check stopped before termination. The follow-up pauses were only 6.620 seconds apart. They failed its predeclared eight-second separation, although both positions were present in IndexedDB. This trial therefore establishes playback and switching within the open session only.

## Candidate confirmation

The publisher now asks for the index relevant to its accepted write. That request joins the same paced queue used by periodic reads. Its result must still match the source grant, generation and signed content digest. A peer can continue reconciling its other indexes while the publisher confirms one post. No second write is needed.

With candidate app fingerprint `b0f258fbe7c5885d` in the two test publisher contexts, a background read overlapped the write again. The publisher sent one commit and received the matching acknowledgement. It then requested the primary index 0.845 seconds after acknowledgement. The response contained the matching entry and the ordinary publish operation succeeded. Safari was still loading the unmodified public frontend for this check and displayed both signed source cards.

In this candidate-publisher run, Safari paused the videos at 2.989 and 12.371 seconds and resumed both within the same session. Before termination both new pause positions were in its database, at 6.340 and 15.484 seconds. After relaunch, the fresh Safari process rejoined silently with a new viewer identity. Separate taps resumed the correct moving pictures at 6.340 and 15.484 seconds. The owner’s fresh text and video reached Safari after the contributing publisher closed. The viewer observed one remaining chat connection, although its departure hash did not match the hash sampled before the receiver relaunched. The previous, in-session run had matched the departing peer.

In a separate UI observation, the ready Play button appeared in the exact rectangle previously occupied by Get for both posts. No pointer was down during these two instrumented transitions. This establishes that the buttons share a location as readiness changes. The earlier native tap that selected Play while aiming at Get remains a usability concern.

## Public frontend

[PR #470](https://github.com/ezzye/same-end-mark-2/pull/470) merged at `e13a05bd`. The Pages commit is `dc3aea23` and the app fingerprint begins `b0f258fbe7c5885d`. The coordinator and room protocol were unchanged. The final source passed all 2,452 standard tests, 75 directory tests and 11 guarded Mac browser composer cases. Focused tests exercise the original stale read, a single accepted write, the matching post and caption index, legacy and profiled video, audio, both still variants and revocation during an authenticated read.

In the first public repeat the granted publisher submitted one signed post. The coordinator acknowledged it at 10.780 seconds on the publisher trace. The fresh primary read began at 10.783 seconds and returned its matching entry at 10.900 seconds. This public run confirmed the ordinary case. The overlapping read was independently observed on the candidate.

The public receiver stayed silent on arrival, played both distinct videos after deliberate taps and restored two independent positions. The original pauses were 3.018 and 12.413 seconds. Before relaunch they were 4.441 and 13.982 seconds. The fresh Safari process rejoined with a new viewer identity and both pictures resumed at their own positions. The remaining publisher's text and new signed video were observed in the receiver UI after departure. The post-relaunch inspector missed the associated peer message and this run failed its strict survivor-wire gate. The publisher independently matched the departing peer and the receiver showed one remaining connection. The missing observer frame prevents an overall pass for this combined run.

In a separate public departure test, the observer covered the entire peer connection. The receiver and owner identified the same departing contributor. Safari had one remaining ready peer. A new signed eight-second video from that peer and a new message arrived. The receiver observed the card on its peer data channel and recorded zero new playback events. This test measured post arrival. The first public run measured deliberate playback from the original two sources and restoration after restart. Neither test measured physical iPhone listening or cellular transfer. The link was revoked and the room remained unlisted. The owned simulator was deleted, the existing simulator was preserved and the resource audit passed. All 39 public frontend assets, the previous frontend and control capabilities were read back successfully.
