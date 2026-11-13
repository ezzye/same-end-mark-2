# Peer-delivered replies — 13 November 2026

PR [#171](https://github.com/ezzye/same-end-mark-2/pull/171), merged as `c194a278f5b04cb81482a62d9442224f45535d5b`, adds replies beneath room posts. Replies use authenticated peer links, bounded validation and acknowledgement. A reply draft remains accessible if its parent leaves the current feed. Display names are member-supplied; acknowledgement does not mean a message was read.

## Qualified scope

The final local regression run passed **3,359 checks across 353 files**, including build, types and documentation checks. The final browser-case-only adjustment did not change the application bundle or other frozen source. Its actual two-peer browser run passed in **74.524 seconds**:

- Both participants sent ordinary form replies and received peer acknowledgements before media playback.
- Explicit Play decoded the generated H.264/AAC clip; replies did not trigger another Play or replace the selected player.
- A reader's row stayed at the same position. While typing, the focused editor moved less than half a pixel, with the same draft and caret selection.
- After 205 ordinary posts displaced the parent, the unfinished reply remained visible, focused and editable.
- Reopening a viewer and receiving a reply to absent chat showed that the parent was unavailable without starting playback.

A separate design/usability critic reviewed the code and measured browser results. A separate Editor read four delivered screenshots: attributed replies and draft controls were coherent and visible. One screenshot was cropped and did not independently establish its missing-parent heading. Motion and human listening were not reviewed by that screenshot review.

## Retained failures and corrections

`r76-replies-full1` and `full2` exposed incomplete fake-DOM fixtures for real DOM methods used by the reply UI. The fixtures were corrected without removing assertions. The large second log was retained as a losslessly verified compressed archive. `full3` used an operator stack-trace override that broke two existing stack-sensitive fault-injection checks; ordinary Node stack behaviour was restored for passing `full4`.

The first native run failed its row-anchor assertion while an editor was focused. It did not record sufficient measurements to establish editor stability, so that run remains failed. The independent critic distinguished the ordinary-reader invariant from the focused-editor invariant. The next declared case measured both, stored the measurements before asserting, and checked visibility, draft, focus and caret. It passed without changing the application. The original executed case and failed report are retained.

## Published release and public trial

Both existing AWS functions were updated through the existing stack. Their downloaded deployment packages matched the tested package, including all 30 members; the recorded runtime, memory, timeout, concurrency and public-access settings matched the baseline. This does not claim an independent comparison of every environment value.

The existing GitHub Pages branch published static commit `57a3f611a3d25c5be957512feafd4e946ff4efc4`. Its successful build checkout was verified, followed by all **27 served assets**, the apex redirect and AWS frontend bytes. The application SHA-256 is `df405ea62737b04e646e2c0cacdafc035633cfa799ebf2e99d469e65b27cdae9`. Older content-addressed application assets were retained for open clients.

The public [sameend.com](https://www.sameend.com/) trial passed in **47.621 seconds**: ordinary homepage tab capture, a uniquely matched public request and host approval, explicit viewer admission, automatic finite-video preparation, explicit native playback and two-way replies on the same post. It observed 15 video frames and decoded-audio bytes increasing from 0 to 2,132, with at most one audible player. Reply arrival retained the same player and advancing position. The synthetic listing was unlisted and independently absent from the directory afterward. Independent raw review and fresh checks confirmed cleanup of the exact owned browser and helpers.

GitHub's source CI job [43462447458](https://github.com/ezzye/same-end-mark-2/actions/runs/43462447458) failed **before any steps started**, citing the account's payment/spending restriction. Local regression results and the successful Pages build remain separate evidence. Billing was not changed.

## Remaining limits

These browser trials used generated media, two contexts and one Mac. They do not establish physical phone/Windows compatibility, separate-network resilience, human hearing, real-event editorial quality or owner acceptance. The optional offline HTML-note test was not run.

Chat and replies remain ephemeral to the current page. Preserving them after page closure is still required by the full-feed recovery goal. Selected-file export, source permissions, substantive DeepSeek editing, multiple independent publishers and the full disruption envelope remain open. **SF-01 through SF-07 remain open.** See the [shared acceptance contract](resilient-social-feed.md), rather than treating this reply release as completion of the supporter feed.
