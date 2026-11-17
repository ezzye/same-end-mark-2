# Standalone scoring calls on the physical 5G viewer

A goal used to reach the phone as a description of a cross. The released Editor now has a narrowly scoped way to keep the scoring outcome when the same speech excerpt mangles the tally.

## The follow-up headline fix

The follow-up release checks wording that claims a change of score position when the signed goal call only establishes who scored. The two-browser regression used the exact headline and body captured on the Pixel. The original build repeated the bad headline in the replay. The revised build delivered “Home team scores” and “The home team has scored.” All 2,165 application and 76 directory tests passed for this follow-up.

In a second public room, the Pixel joined from the homepage over 5G and played both clips after direct actions. The signed goal post passed the separate check for an unsupported scoreboard position.

On that run the headline was “HOME TEAM SCORE FROM A BALL INTO THE BOX”.

One separate gate failed. At play selection the receiver had no signed speech excerpt for that specific goal clip. Its video, sound, and linked Editor text were present. The signed evidence for the Editor post arrived. Whether the separate clip transcript was generated, arrived late or failed to transfer was not established.

The penalty clip completed in 16.6 seconds during the advert break (376,342 bytes). The goal clip was 38.1 seconds and 459,280 bytes. No new clip was issued during the detected break. The browser decoded audio and moving picture. No listener checked the phone speaker.

Follow-up source c3e7df3b and website 624b2759.

## First public run on the phone

The Pixel 10 Pro XL joined through the room listing on the public homepage. Android reported 5G with Wi-Fi off. USB carried test controls. Its internet connection carried the room traffic.

During the advert break, the phone completed the earlier penalty clip in 11.3 seconds (389,699 bytes). Its saved copy matched the bytes it played.

The later goal clip ran for 38.1 seconds. The file received on the Pixel contained 456,105 bytes. Its picture moved and its audio decoded with a nonzero level. Speaker audibility was not checked by a listener.

The goal passage on the phone read “The home team attacks down the right and the ball comes into the penalty area. It ends up in the net, and the home team has scored. The players had returned to the field before the move, and the attack came down the right flank before the cross into the box. A goal is in, and the home team needs one more.”

The first physical run also exposed a separate mistake. The headline said “The home team pull one back.” The cited words establish a goal but give no reliable evidence that the home team was behind, or what it needed another goal for.

The viewer saw no advertising post. The sharer issued no new clip during the recognised advert break.

The temporary listing and phone tab were removed. USB forwarding was restored and the test browser closed.

## Why the earlier goal disappeared

The earlier 5G viewer received “It follows an attack down the right, with a cross into the penalty area.” The source contained a direct goal call joined to a garbled score in one sentence. The old check could discard the scoring clause and keep the build-up.

In the controlled replay, the same signed words now produce “Home team scores” and then “Home team celebrates its goal.” The side comes from the cited action. The numerical tally remains unknown.

## What was checked

Two real browser sessions reproduced the earlier receiver copy and verified the new headline and body. All 2,158 application tests and all 76 directory tests passed. An independent functional critic challenged the result with an overlapping disallowance and a VAR check. Both stop a stale goal post.

A separate reader reviewed the received cards at phone width. The outcome and home side were clear, and the words gave no reliable club name or tally. The reader sampled the received movie and saw the moving generated field and goal marker. File inspection found nonzero audio. No independent listener judged the words from the phone speaker.

## What this test leaves open

This was a generated football programme with one Mac sharer and one physical Android viewer. The scoreboard reader was switched off to isolate speech. A numerical score, an entire match, and two independent sharing laptops were outside this check.

To try the release, open Same End on the sharing computer and share a tab with sound. A viewer can join from the homepage if the host lists the room, then tap a received clip to play it.

## Release and scope

Source [PR #383](https://github.com/ezzye/same-end-mark-2/pull/383), merged at `fd0b73d3d70ce6e53e2a2412bf7dedee4832fc74`. [Pages deployment](https://github.com/ezzye/same-end/commit/55d6bd04a1972747132fe613e8562803a85d7944) was verified against 38 assets, the previous application and the coordinator capabilities. Both AWS function packages matched the previous deployment. Programme media used peer connections.

The follow-up [PR #384](https://github.com/ezzye/same-end-mark-2/pull/384) merged at `c3e7df3b8d3354bf5da8c341abe755affdc72797`. The [public Pages commit](https://github.com/ezzye/same-end/commit/624b275984dd72156c0c192de8b7da31c0554137) served all 38 expected assets.
