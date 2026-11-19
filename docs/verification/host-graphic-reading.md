# Historical trial of selective programme graphic reading

The trial below describes the experimental build. The release removed its image reader, API and provider integration after the footage comparison. Current clip editing uses the programme audio. Local scoreboard observations remain available for labelled score updates.

The host's programme tab automatically checks for stable graphics and can send small crops to OpenAI. The sharing screen describes this before capture starts. The host can turn automatic reading off or preview and send a specific crop. Audio, continuous video and full-screen desktop capture are outside the graphic reader. The existing local Tesseract scoreboard reader works independently.

With automatic reading on, the browser looks for an edge graphic that remains steady across two samples, skips repeats, recent local OCR on that edge and detected advert breaks, and spaces automatic reads at least 30 seconds apart. A precise host choice is available for a lower third, title or other graphic the detector overlooks. OpenAI extracts visible writing. Only recent aligned text can enter DeepSeek's next Editor request as unverified background. It expires after 45 seconds. A game clock or name in this text cannot establish a score change, scorer or quote. The verifier works from the cited speech.

## Cost and operation

The service uses OpenAI GPT-5.6 Luna for graphic reading. The model has published image-token accounting and supports Chat Completions. A request uses a single baseline JPEG up to 768 pixels per side and 96 KiB, with metadata removed, a fixed instruction and at most 160 output tokens. Its $0.00125 reservation includes headroom above the bounded request at the prices checked on 18 November 2026. The room limit is $0.025, about 1.90p using the 17 November ECB exchange rates, before tax or payment fees. At most 20 attempts fit. The separate text services have their own spending policies. [OpenAI model and pricing](https://developers.openai.com/api/docs/models/gpt-5.6-luna) · [OpenAI image input accounting](https://developers.openai.com/api/docs/guides/images-vision) · [ECB rates](https://www.ecb.europa.eu/stats/exchange/eurofxref/shared/pdf/2026/11/20261117.pdf)

Before sending a crop the backend checks the active room host and commits both the room reservation and shared free-credit grant reservation atomically. Uncertain and failed attempts keep their reservations. Reloads, reconnection and a new worker cannot reset the room allowance. Room and grant records contain request hashes and figures. The app keeps the image in memory during processing. OpenAI receives it under the account's API data controls with storage disabled on the request. [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)

In the AWS package, ScreenVisionEnabled defaults to auto. The grant-only setting, dedicated key, active grant dates and shared billing store are required. Setting ScreenVisionEnabled to false disables graphic reading. The local server can use the existing TABLE_NAME and AWS credentials for that same durable grant ledger. Configure the existing OpenAI grant and DeepSeek Editor key to exercise the full local path. No second local grant is created. The public control service has not been deployed by this change. Review prices and eligibility when renewing the grant. [Credit benefit](https://developers.openai.com/api/docs/guides/chatgpt-api-credits)

## Live synthetic check

One generated scoreboard was sent through the actual provider adapter and shared billing ledger. OpenAI returned HTTP 200 and correctly transcribed both team labels, score and clock as “FOX 2 - 1 OWL 62:17”. Usage was 329 input and 22 output tokens. At published standard prices the estimate is $0.0000922, approximately 0.007p before tax. The room permanently reserved $0.00125 for the request. This establishes one synthetic reading. Real-broadcast graphic accuracy and savings across an entire match remain unmeasured.

A separate headless Chrome test used host and viewer tabs, a generated programme track and a test reader on the authenticated route. The local preview sent nothing. The confirmed manual crop measured 768 × 225 pixels. Its returned text reached the normal Editor request alongside signed transcript evidence. A new, stable edge graphic then triggered a 631 × 124 automatic read. Leaving it in place for a further 18 seconds produced no additional request. No camera or microphone was requested. The synthetic screen and fake reader measure routing and selectivity, while the separate live API probe measures text extraction. [Browser check](https://github.com/ezzye/same-end-mark-2/blob/0a12880507b38215e251e5d31d40fda093d8037d/apps/family-pilot/checks/host-screen-vision-browser.mjs)

## Saved Spain–England comparison, 18 November 2026

Four football passages in two recordings of the same ITV commentary aligned at a 254 ms offset. They covered a first corner, a save, England's opening goal and a replay, totalling 78.06 seconds. Each edition also included a separate advert with different audio. The comparison held the selected squad and the host's local Whisper passages fixed. Production browser code performed the image selection, local scoreboard recognition and time-bounded handoff to the Editor.

| Observation | Clean recording | Burnt-in subtitles |
| --- | --- | --- |
| Automatic scans and stable candidates | 26 scans, seven stable | 26 scans, none stable |
| OpenAI requests, feature off / on | 0 / 0 | 0 / 0 |
| Off / automatic / targeted-crop clear reports of three live events | 1 / 1 / 1 | 1 / 1 / 0 |
| Appropriate silence on replay | All conditions | All conditions |
| Five preselected diagnostic crops at provider list price | 0.0307p | 0.0336p |

Local OCR had already recognised the scoreboard edge for each clean automatic candidate. The subtitled edition yielded one candidate that did not stabilise. Ten separately selected diagnostic crops went to OpenAI. The clean save crop gave the score and time. The clean penalty crop gave the pre-kick 0–0 correctly and invented a competition label. Four subtitled football crops returned readable caption text, including Ben White, Bellingham, Unai Simon and Harry Kane. None added those names to a returned post. The subtitled pre-kick graphic accompanied an empty Editor response where the baseline reported England's goal. One generation per distinct input limits attribution.

Repeated local readings confirmed a displayed 0–0 before the goal and 0–1 afterwards in the clean edition. The signed speech said England had struck first. Neither edition fired the stricter automatic score-change callback. Both adverts also escaped the local speech-based ad detector in a separate 41-second check per edition. The deliberately selected advert crops yielded a brand fragment or small print. These image readings do not currently update the break state.

Across both editions the ten real OpenAI calls used 2,855 input and 231 output tokens. Eleven unique DeepSeek Editor generations and seven verification calls used 46,587 input and 852 output tokens. At the published rates and 17 November ECB exchange rate, the study used about 0.0643p of image reading and 0.1178p of text editing, or 0.1821p together before tax. Identical Editor inputs across arms shared a single result. The experiment used the existing OpenAI grant and prepaid DeepSeek account. [DeepSeek pricing](https://api-docs.deepseek.com/quick_start/pricing/)

A separate local-only scan at eight-second intervals across each complete recording yielded 35 potential crops in the clean edition and six in the subtitled edition, before the room cap, local-score and advert gates. It sent zero images. This pass establishes the underlying graphic selector's coverage. The paid and editorial findings above describe the matched passages.
