# ADR-082 · Captioned photos between clips

20 November 2026. The primary sharer’s selected browser tab can supply a small picture to the room independently of a recorded clip.

## Choosing a picture

The sharer compares two frames 1.3 seconds apart. It looks for change and visible detail, discards dark, flat and repeated samples, and favours the clearer of the two candidates. A scene change, a confirmed score change or a sound cue can bring a sample forward. The source waits about a minute between successful photos. Publishing a clip postpones the next photo and cancels a pending candidate. Known advertising nearby, a stopped track or a change of source can veto the picture during a short local hold. Unrecognised adverts can still pass.

The first release quoted the nearest recognised speech or displayed how long the host had shared the tab. On a phone this produced a shareable football photo captioned with an isolated name. Captions now use the programme title when selected, nearby intelligible commentary and, in football, a recently confirmed scoreboard on the same capture. When the host enters a recognisable fixture as the source note, it can also supply the match title. Other free-form notes stay out of the photo. The score belongs to the time of the picture. A later goal during the publication delay cannot update an earlier photo. When a graphic obscures the score, a recent pair of corroborated team labels can still orient the reader. The caption attributes the teams to the earlier scoreboard and leaves out its score and clock. Commentary is attributed to the programme audio so a post does not identify a person on camera from a spoken name alone. If there is too little evidence, the caption falls back to the programme context it can establish. Preparing and sharing this caption requires no extra network request.

## Distribution and sharing

The host compresses the frame to a JPEG of at most 32 KiB. Its signed room card binds the picture hash, caption, dimensions and capture time to the source. Peers transfer the image through the existing object channel. A viewer can receive a picture with video off. Automatic fetches use the room's adaptive image allowance, one at a time. A verified JPEG must decode before its photo card appears.

The host and forwarding peers keep a bounded history of up to 48 signed photos in the current room, in memory. A late viewer can follow a private link to a particular retained photo when a holder is available. The sharing dialog prepares the verified JPEG, complete caption and the photo's private room link. It checks the source's existing export permission for the file and rechecks it at handoff. Browsers can offer a native share chooser or separate JPEG download and caption copy. The destination application controls what it accepts.

The host can turn off pictures, and a viewer can turn off automatic picture fetching. Programme JPEGs use the peer network. The source selection and capture run locally and require no AI call. Existing clips and their poster images retain their own identity and permissions.
