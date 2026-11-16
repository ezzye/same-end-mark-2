# Clip-card updates on the physical Pixel

A Pixel on cellular data joined the public room from the homepage while a Mac shared a generated tab. Around an hour into the room, some USB observations of the page took over five seconds. The USB endpoint remained available. In a short CPU sample of the room tab, repeated clip state lookups called the storage pruning code, and several control labels separately formatted the same local timestamp.

The candidate takes a fresh state snapshot for each clip row, reuses its control label, and shares one local time formatter across clip rows in the same render. A later render reflects changes in availability, locale and time zone.

On the same physical Pixel, a deliberately isolated 64-card component fixture ran in four fresh tabs, sequentially in previous, candidate, candidate, previous order. It checked text and accessibility-label hashes at every step and changed availability on the fourth render. Each version showed all 64 play controls only after that change. State reads per update fell from 256 to 64. The median update times after the initial render were 43.6 and 44.8 ms for the previous build, and 7.6 and 10.7 ms for the candidate. The trial used the real timeline component, generated cards and a simple local state provider. It measured rendering without a P2P transfer or playback. The temporary tabs and debugger forward were removed.

The preceding public build (PR #335) produced a playable signed clip and correct scored Editor text on the Pixel. Its physical trial stopped at about 75 minutes when the unchanged 4 GiB test guard measured 4.04 GiB across owned processes. Memory pressure was normal. The large, short-lived increase occurred in the sharing application's renderer around clip publication; the generated source tab stayed small. An earlier spike in the same run dropped back towards 2 GiB on the following five-second sample. This does not establish a retained leak or qualify 90-minute renewal.

A separate reviewer checked click handling, both feed modes, locale and time-zone changes. The focused checks cover a late-arriving clip becoming playable in place and a change of local time zone on the next render.
