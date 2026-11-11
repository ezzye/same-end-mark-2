# Ready-first clips: current policy and qualification

The owner changed the priority on 11 November 2026: a completed, playable delayed clip is more useful than newer downloads that never reach the screen. [ADR 052](../../../docs/decisions/052-ready-clips-before-live-freshness.md) records the decision. Source, controlled browser results, deployment and household acceptance must be recorded separately.

The current increment preserves one useful automatic transfer through newer arrivals, uses an eligible local copy before an unnecessary remote transfer, and gives video a bounded turn while audio recovers. Whole-file verification and native readiness remain separate. Recorded clip sound may take over only through the sound-owner fences; a confirmed-muted picture is preferable to blocking the picture on an unavailable live baseline. Poster and caption rows remain useful preparation targets; hiding the whole row would prevent focus-driven preparation.

## Bounds

The delivery slice retains the 3 MiB automatic-object bound, five-minute overall transfer limit, 45-second verified-progress idle guard and 30 MiB rolling whole-object charge limit. Expiry, current room authorisation, native backlog, retired-channel bytes, storage limits and explicit user commands remain authoritative. Five minutes is an engineering bound, not a promise that every connection can complete every clip. A smaller authenticated rendition is useful when available. No HTTP/CDN programme-media fallback is allowed.

## Reproducible current checks

From this application directory, `npm run check:ready-first-source` runs seven pure operator checks without launching a browser. They check exact transfer evidence, rendered visibility, bounded observation, inventory changes and default-safe sound activation. The full component runner also includes these cases through `checks/ready-first-browser-source.test.mjs`.

`npm run check:ready-first` runs the actual generated-screen/recorded-tone peer scenario only after the independently reviewed inputs, fresh clearance, private output directory and inspection sentinel have been prepared. Follow [the operator workflow](../checks/ready-first-browser/README.md). The operator requires the approved browser/runtime pins and resource guard; a successful exit alone is not acceptance. Independent RAW review, fresh process/profile/temp inspection and exact sentinel disposition precede quality interpretation. Physical hearing, other networks and devices, long matches and owner acceptance remain separate.

## Earlier audio-exclusive scenarios

`probe-continuation-browser.mjs`, `shared-link-browser.mjs`, `timeout-resume-browser.mjs` and `clip-leanback-browser.mjs` encode the earlier audio-exclusive policy and hold API. They are historical comparisons, not current-policy qualification. Their shared early guard refuses a changed policy before launching a browser, rather than failing later at a removed API or reporting misleading old expectations. To reproduce that earlier policy, check out commit `f151404ab24579f9473130bc37ceefe8b2f2f31e` with its matching browser/runtime and reviewed operator evidence. Do not use their earlier results as proof of the new behaviour.

The new operator and its pure checks are kept in the repository so current qualification is reproducible. Private runtime reports, invitations and capabilities remain outside source control.
