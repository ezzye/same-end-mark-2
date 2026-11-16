# ADR-066 — Full passages, held to the standard of subtitles

Status: patch on `2fdbfb4` (PR #325), 16 November 2026. Not merged, deployed or released. Component checks, one headless two-engine browser run with a scripted gateway, and a small real-provider run on recognition text from a real match. No capture, device or whole-event trial.

## Owner decisions (goal "Open, easy, useful and entertaining")

The text can be wrong, as subtitles can be wrong; no one expects perfection. More text is needed: a wrong word in a three-paragraph passage leaves the gist, a wrong word in an isolated sentence leaves the reader unable to understand.

## What was in the way

1. A signed Editor post could hold 400 characters, about three sentences.
2. The gateway held every claim to at most two quotations of 120 characters, checked by a second model call, and replaced anything it doubted with one raw excerpt headed "From the commentary". On a nine-excerpt window from a real match it returned a single raw sentence or nothing. A headline had to appear word for word in a quotation or it too became "From the commentary".

## Decisions

- **Passage format.** `semk2-commentary/3` has the fields of version 2 and carries up to 1,500 characters (2,400 bytes); the signed entry may be 8,192 bytes. The sharer issues version 3 only when the copy exceeds the version 2 limits, so short posts are unchanged. Quotes, corrections and glossary explainers stay short and are never version 3. A viewer running an older copy of the page ignores version 3 posts.
- **Prompt.** When the fresh excerpts hold enough, two or three short paragraphs separated by a blank line, about 90 to 180 words: what happened; build-up and detail; what the speakers made of it. One paragraph when there is little. The sub-editor sends back a post that is thin against what was said, or that uses stray line breaks.
- **Gist standard.** The gateway adapter takes `standard: 'strict' | 'gist'`. The deployed gateway uses `gist` unless `EDITOR_STANDARD=strict`. Under `gist`, for Editor posts only: the football source-first, named-actor, specifics and unnamed-delivery fallbacks do not replace the post; the headline is kept; and the second model call reads the passage against **all** the excerpts in the window and asks the model checker to reject any unsupported, ambiguous or contradicted factual claim, including actors, actions and outcomes. A refused passage is dropped, never replaced by raw transcript. Corrections, quotes, captions and plain commentary are unchanged. `strict` remains available and is what the existing tests exercise.
- **Running order.** The model is shown the opening of each earlier passage, not all of it.
- **Display.** Paragraph breaks are shown.

## Provider run

Recognition text from the owner's Spain v England capture, seven names in the notebook. Three windows: 101 words in three paragraphs from 203 spoken; 97 words in three paragraphs from 143 spoken; 22 words in one paragraph from 21 spoken. Names were repaired from the notebook ("Lemania Maltonite" became Lamine Yamal, "Seaman" became Unai Simon). Under the strict standard the same first window produced one raw sentence. One passage misread a remark about two defenders' understanding as being about a defender and his opponent: the kind of slip the owner's standard accepts.

## Costs and limits

Two model calls per post, as before; the first now returns up to 1,400 tokens. The gateway timeout for both together is 14 seconds. The gist check is itself a model reading garbled text: it will pass some invented detail and may refuse some honest passages. Nothing has been measured over a whole event.

## Checks

`checks/live-text.test.mjs`: version 3 issue, validation and refusal cases; both versions treated alike by the running order and key moments; prompt and sub-editing; gist accepts a passage and keeps its headline, checks against all excerpts, refuses on a false verdict, and strict is unchanged. `checks/editor-share-newcomer-browser.mjs`: a three-paragraph passage published in Chromium reaches a Firefox newcomer intact. `checks/passage-provider.mjs`: manual, real provider.

## Mixed-version rooms

The sharer sends legacy viewers a separately signed short version with the same post ID and revision. A capable viewer can upgrade it in place. Longer signed entries use bounded peer-message parts. The viewer applies and acknowledges the full post after verification. An interrupted partial entry can be replayed on reconnect. The earlier release-order note describes the original patch. Publish the compatible reader before updating the gateway.
