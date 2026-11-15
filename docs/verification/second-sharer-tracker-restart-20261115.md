# Second sharer through a local tracker restart

A local combined trial exercises an owner and a separately authorised publisher capturing generated browser tabs, a viewer with a retained owner post, an abrupt owner departure and a coordinator process restart. After both remaining participants receive fresh welcomes, the surviving publisher must produce a distinct signed post from the same granted source. Its decoded picture must include a colour change made after reconnection. The publisher then leaves and a distinct newcomer must obtain the owner's retained post from the remaining willing holder, with matching verified descriptors and observed holder-sent media pieces. The newcomer must make no play, audio-resume or audio-start calls before deliberately choosing Play, and decoded frames must then advance.

The predeclared total limit was 480 seconds, including 60 seconds to acquire the browser, 30 seconds per capture, 100 seconds for initial posts, 110 seconds for the later post, 60 seconds per download and 60 seconds per restart or join. The separate cleanup limit was 75 seconds. Resource and input-integrity checks were required. The test uses independent Chromium contexts on one Mac, generated picture and tone, and a test-only local metadata coordinator; browser request and WebSocket routes are guarded. It is not a production coordinator interruption.

## Observations

The original combined attempt and a diagnostic control both failed at the later-post deadline. Both had two active generated captures before the outage, observed owner departure, killed and restarted the local coordinator against its saved metadata, and received fresh welcomes. Neither established a new post from the surviving source after restart. In the diagnostic control the additional publisher's capture tracks had ended after reconnection. These are retained failures, not passing recovery results.

The candidate suspends the second publisher's recording on disconnect, aborts child work and discards its recording buffer. It keeps the original browser capture temporarily, bounded by the earlier of 120 seconds and its original authority deadline. It resumes recording only after the same source receives a fresh authorised grant; an explicit stop, revoked or changed authority, expiry and other invalidation stop the capture. Export consent is not automatically restored. An independent review identified a repeated-disconnect race during resume; the revised implementation re-suspends the recorder and fences stale completion.

Candidate 03 completed the combined journey in 105.145 seconds before the repeated-disconnect race fix. Candidate 04 repeated it on the revised source in 103.135 seconds. In each, the survivor's post was committed and its explicitly played video decoded the post-restart green scene. After that publisher departed, the newcomer joined as a distinct viewer with the holder as its only room peer. Its verified manifest and object descriptors matched the holder's. The holder's wire observer recorded matching media-object pieces during newcomer transfer. Before the newcomer's trusted Play, observed media Play, audio-resume and audio-start calls were all zero. Candidate 03 advanced four decoded frames over 0.166 seconds; candidate 04 advanced four over 0.169 seconds. Each had one trusted newcomer Play. The input checks and owned-browser resource and cleanup audits passed for both runs.

The observer establishes that the holder sent matching media pieces; its piece events do not independently identify the remote endpoint or prove that every transferred byte came from that holder. The sole-peer observation and guarded local routes support the holder attribution. The browser route guards do not audit all browser-process or DNS traffic.

Private retained receipts contain diagnostic material and are not reproduced here. Their SHA-256 values are:

| Run | Receipt SHA-256 |
| --- | --- |
| Combined 01 | `89ad31a9709c42bc60629c1de7c95585a146830cdd22bb68b58fc84cd026a3de` |
| Control 02 | `e120fb4758baa63d24526dfc7ddf46edad54236cffb363257f81b7907d8a93ca` |
| Candidate 03 | `743077c838881f01ad9cc11dbc2768147901fb7d75a9a7356f5ffe4f0d064c17` |
| Candidate 04 | `956e2e10aafb0899aa6d32d48da44c5b8a7adc5d1af6e5725636f335a5c56540` |

These runs qualify this local generated-content scenario only. They do not establish a deployed coordinator restart, physical-device or separate-network recovery, human audibility, real-match editorial quality, prolonged endurance or owner acceptance. SF-03 and SF-05 remain open.
