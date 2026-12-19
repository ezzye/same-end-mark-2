# Goal or Save from social posts

19 December 2026 · [Sample room](../decisions/153-last-kick-at-wattens.md) · [Directory](../decisions/151-listed-room-search.md) · [Invitations](../decisions/142-personal-invitations.md)

## Try a public link

| Open in a fresh browser | What to check |
| --- | --- |
| [Saturday post](https://www.sameend.com/?utm_source=matchday) or [click ID](https://www.sameend.com/?fbclid=sample) | Play sample room appears on Home. The film waits for a tap. |
| [A friend chose Goal](https://www.sameend.com/?igsh=example&utm_medium=social#kick=goal) | Choose Save. The comparison reveals the friend’s Goal after the replay. |
| [A friend chose Save](https://www.sameend.com/?utm_source=matchday&fbclid=sample#kick=save) | Choose Goal. Challenge a friend produces only `https://www.sameend.com/#kick=goal`. |
| [An earlier illustrated prediction](https://www.sameend.com/?utm_source=matchday#call=out) | The illustrated play opens with its original Goal and No goal choices. |

Put any campaign parameters before the `#`. Use the unmodified link from the room controls for a private invitation. Never put room details or access keys in a query. Opening a public sample gives no access to a room.

## Scope

The previous build hid the sample for any query and discarded a friend’s call. A fresh mobile-sized Chromium and WebKit visit reproduced the missing card with each of the first two links. The local Chrome test also failed on the original bundle with combined tags.

[The new check](../../apps/family-pilot/src/sample-room.ts) uses decoded query names, case-insensitively. It accepts `utm_` names with an alphanumeric or underscore suffix and a finite list of click and share tags, including `fbclid`, `igsh`, `mibextid`, `ttclid`, `twclid`, `li_fat_id`, `rdt_cid` and `gclid`. Repeated tags work. Their values cannot select a prediction. The original URL stays in the address bar. This change adds no analytics.

Any other key, even alongside a recognised one, keeps the sample hidden. Only the four exact challenge fragments above and an empty fragment qualify. The check never cleans a private URL for admission. A query on a short private `#go` invitation still fails its own validation. [Public room targets](../../apps/family-pilot/src/public-room-link.ts) still require their single parameter. Approval, device pairing, hosting and planned visits use their existing handlers.

## Repeat on loopback

From `apps/family-pilot` with the project dependencies and Chrome installed, run these checks on a clean build.

```sh
npm run check
npm run build
npm test
node checks/sample-room-browser.mjs
node checks/lasting-page-entry-browser.mjs
node checks/lasting-page-entry-browser.mjs --listed
node checks/room-search-browser.mjs
node checks/invited-follow-browser.mjs
node checks/room-device-choice-browser.mjs
mkdir -p .local
ENTRY_REPORT="$PWD/.local/entry-report.json" node checks/approval-entry-browser.mjs
node checks/plan-invitations-browser.mjs
```

Run the sample browser check again with `SAMPLE_WEBKIT` or `SAMPLE_FIREFOX` set to that Playwright engine’s executable. It checks five widths, playback, comparison, an intercepted share, history navigation and a private-by-default start. The page-entry check uses different owner-issued links for two browsers, checks that a tagged private link fails before retrying the original, and reads a guest post after the owner leaves. The listed variant checks admission controls and the absence of invitation secrets in the directory.

For publication, compare the qualified bundle against the staged and public site. Repeat the links above from both the bare domain and www. Check the address, first screen, outcome and clean share. The browser tests simulate incoming links and capture the share locally. They cannot guarantee how every social app rewrites a URL or whether an app preserves a fragment.
