# ADR-092 · A closer feed

22 November 2026. Owner request: tighten the spacing for a more compressed feed.

Cards in the room feed sit nearer together: 9px above and below instead of 15px, and smaller gaps round media and the fold-out lines. Where a mouse is in use, the small controls (More, What was said, Share, Send video, Reply) are 30px high and the video buttons 36px. On touch screens every control keeps its 44px target.

Measured on the same generated feed at 460px wide: 3,379px tall before, 2,618px after.

The rules are one block at the end of the feed styles in `index.html`. Checked in headless Chromium with a fine pointer; not checked on a phone.
