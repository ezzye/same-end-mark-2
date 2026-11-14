# Bandwidth, processing and cache model

This is a planning model, not a measurement of the owner's Macs, phone, Windows machine or internet service. Use decimal bits/s for network rates and bytes for storage, with explicit conversions. Real load tests replace every assumption before sizing or promises.

## Sustainable forwarding

For a candidate upload bottleneck, estimate:

```text
mediaRate = selected video bitrate + selected audio bitrate
edgeBudget = mediaRate × (1 + measured protocol/retransmission overhead)
usableUpload = sustained measured upload × (1 − safety headroom)
remainingUpload = usableUpload − existing and pending reservations
additionalEdges = floor(remainingUpload / edgeBudget)
admittedEdges = min(additionalEdges, CPU limit, memory limit,
                    browser/session limit, rooted coverage limit, relay limit)
```

Use rolling conservative goodput, not the network interface's advertised speed or a one-off peak. The source must also sustain encoding the offered ladder. A forwarder does not decode/re-encode; its constraints are verified object availability, hashing, session handling, memory and egress. Browser suspension makes a previously strong peer unsuitable until revalidated. In the family pilot every viewer initially enables forwarding, including on a metered connection. The sharing preference can disable it. Viewers can advertise verified post fragments while downloading.

**Illustrative arithmetic:** video 4.000 Mbit/s plus audio 0.128 Mbit/s, 15% overhead and 30% upload headroom gives 4.7472 Mbit/s reserved per edge. With no existing reservations, a measured 20 Mbit/s bottleneck allows at most two such edges under this model; 50 Mbit/s allows at most seven. CPU, TURN and coverage can lower that result. This does not explain Mark 1's observed limit: Mark 1 also had a configured two-slot policy, and the new limit must be dynamic and measured.

Three viewers supplied directly require about 14.24 Mbit/s of source upload in that example. A source feeding one suitable forwarding viewer which supplies the other two uses about 4.75 Mbit/s source upload and 9.49 Mbit/s forwarder upload. The swarm still delivers three copies across three delivery edges: peer distribution redistributes cost; it does not eliminate it. Actual multi-supplier scheduling, duplication, recovery and retransmissions add traffic. The source must inject at least one complete copy of every advertised rendition that it expects the swarm to retain; advertising an expensive ladder is not free.

TURN adds its own ingress and egress workload to each relayed edge. Record both endpoints' allocations, transport type and reservation; multiple candidates and restart overlap may consume more than one allocation per logical edge. Do not count two sides of one media flow as two independent delivered copies, or count only one side of a relay's network cost. Coturn's directional reservation accounting, port pool and allocation limits are separate constraints. Eight available ports or allocations cannot be converted into eight usable HD viewers.

## Candidate quality and source profile

The first experiment should offer a low video tier, a 720p30 tier and a 1080p30 tier, with a separately protected audio track. These are candidate configurations, not supported-quality claims. Start with one proven browser publisher and a small ladder its hardware can sustain; add 60 fps or higher resolutions only after encode, thermal, network and output tests. A low tier exists to recover genuine picture, not to relabel audio-only as video.

Select encoder rates using representative high-motion footage and text/detail, not a static test page alone. Define the source resolution/frame rate, encoder profile and bitrate envelope, output frame progression, dropped frames, visual degradation and A/V skew before testing. “HD” refers to an actually delivered qualifying rendition; it is not inferred from a preferred-quality setting. The owner must approve the release quality envelope and device scope before G3.

An initial scheduler proposal gives current audio and near-playhead video deadlines precedence over history and upgrade probes. Start from the lowest qualified video tier when estimates are unknown, downshift after sustained deadline failure, and attempt one bounded upgrade only after sustained headroom. Proposed experiment parameters: ≤5 seconds of deficit before downshift, ≥30 seconds stable surplus before upgrade, one upgrade probe per 30 seconds, and ≤2 seconds/one object of duplicate probe data. These parameters are configurable hypotheses; hysteresis and useful output, not the constants alone, determine acceptance.

## Buffer and bounded cache

```text
verifiedBufferSeconds = contiguous verified, compatible media after playhead
approxBytes = encoded bits/s × retained seconds / 8
memoryBudget >= pinned init + requested objects + verified cache
                + transport queues + demux/decoder/browser overhead
```

Track audio and video independently, and distinguish encoded verified reserve from decoder-ready reserve and actual output. Proposed ordinary starting reserve is four seconds per necessary track. Experiment with adaptive reserve from two to twelve seconds, rising after measured stalls and declining slowly after stability. The larger reserve increases live lag; it cannot preserve a fixed low latency under every network. A proposed 3–10 second healthy capture-to-render target must be measured across the whole pipeline; it is not compatible with every maximum-buffer choice.

A two-minute rolling cache at 4.128 Mbit/s contains about 61.92 MB of encoded bytes per rendition, before extra browser/decoder overhead. Three renditions are the sum of their actual rates, not three times the highest rate unless that is what is stored. Start with a 120-second operator retention experiment and smaller device-specific memory budgets. Count verified persistent storage separately from memory, use quota APIs and eviction, and fall back to a smaller cache when storage is denied. Browser-only private/low-storage sessions cannot promise durable downloads. No service worker supplies an HTTP media route.

Retain only authenticated intervals within policy; pin init data, current playback and bounded in-flight requests. Evict unpinned history before current reserve. After all peers discard an object, it is unavailable. A live source/network outage longer than the verified reserve cannot yield uninterrupted live playback. A bigger buffer could mask a short handover, but it cannot repair ICE, exhausted TURN capacity, missing video or a failed decoder. That is why the historical two-minute and ten-minute waits are not attributed to “not enough cache” without evidence.

This cache is temporary live/time-shift storage, not an offline-download product. Offline travel playback would need a separate product decision covering complete retained programme availability, browser storage limits, access policy and expiry; it cannot fetch future live video while disconnected.
