# Long-room transcript and source-quote rendering

In the 16 November Mac-to-Pixel trial, the host run stopped around minute 55. The five-second sample that tripped the existing 4 GiB guard recorded about 2 GiB of growth in one Chromium renderer. The footprint is a sum across owned processes and can include shared pages. The storage estimate near the stop was about 55 MB. The cause of the spike is unresolved.

Two sequential before/after comparisons used a native Mac Chrome for Testing browser and the actual commentary history and timeline renderer. They used 180 generated transcript entries and a feed growing from 36 to 108 Editor cards over twelve renders. The fixture exercises display and proof lookups with synthetic inputs. No capture, transport, physical device or provider was involved. Browser ownership, sampling and cleanup used the existing functional memory guard. The second comparison also checked all rendered text for equality at every step.

| Second comparison | Previous | Candidate |
| --- | ---: | ---: |
| Reads of the current transcript list during rendering | 3,744 | 1 |
| Element creations | 2,664 | 1,836 |
| Quote elements retained across updates, summed across steps | 0 | 828 |
| Median render time on this Mac | 16.05 ms | 9.3 ms |
| Last browser DOM node counter | 5,782 | 4,126 |
| Maximum sampled owned footprint | 0.646 GiB | 0.643 GiB |

Both builds showed the same words, reported current evidence before the correction and stale evidence afterwards. Each browser was closed and its cleanup checked. The short comparisons do not reproduce the large footprint spike or qualify renewal. The independent reviewer checked reconnects, corrections, same-revision conflicts, archive rotation and quote ordering. Regression cases cover source quotes remaining in an open disclosure and independent proof arrivals taking effect between transcript updates.
