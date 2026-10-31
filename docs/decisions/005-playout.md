# ADR-005: Continuous low-latency playout

**Status:** accepted documentation baseline; latency and recovery targets proposed only. **Requirements:** R022–R028, R031, R035.

Use a bounded continuous verified buffer and explicit programme timeline. Propose 3–10 seconds capture-to-render as a benchmark hypothesis; measure it rather than promise it. Preserve user pause, playhead, verified cache and epoch through handover. Recover network supply and decoder separately; only switch from a usable supplier once replacement media verifies. Report real lag and let it increase in an outage. Audio/video remain synchronised and are independently observed.

A universal five-minute delay adds unnecessary latency and cannot repair sustained supply below demand. Optional watch-together mode can select a separately disclosed delay. Repeated automatic seeks to wall-clock time can disrupt viewing and erase user intent; use bounded drift correction and explicit jump when retained content has gone. Validate physical-device startup, A/V offset, stalls, discontinuities, background/resume and transition under load before publishing goals.
