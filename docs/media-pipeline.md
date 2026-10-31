# Primary browser media pipeline

This is the chosen first pipeline to qualify under R007–R012 and R024–R030. Keep one primary source-to-output path before adding alternate renderers. It is not a claim that every browser can encode or decode this profile. The owner requires browser-only use; unsupported configurations are explicit.

## Publisher

The browser obtains a user-approved tab/screen capture stream. The browser's capture selection and permission gesture remain under the user's control. Detect video and audio tracks independently; a visible captured tab does not prove tab/system sound is captured. A missing or silent audio input is surfaced before a full A/V share is advertised. Protected or otherwise unavailable capture content cannot be made available by this architecture.

Use a qualified browser source adapter with WebCodecs H.264 video and AAC audio encoders, a maintained reviewed fragmented-MP4 muxer, and a monotonic source clock. Capability probes use exact configurations and a real short encode/mux/decode/output check. Encode each selected rung once, with matching source timestamps and aligned random-access boundaries. Browser encoder support is a separate qualification from viewer decode support, especially AAC on Windows. If this path cannot produce sustained valid output on a browser, that browser cannot publish the baseline profile; do not silently use an unrelated recorder or decoder path. A future WASM encoder or alternate codec requires its own measured source profile, CPU/thermal budget and ADR.

The preferred first experiment uses separate audio and video tracks, approximately two-second intervals, one independent video random-access boundary per interval, and stable initialization objects per codec configuration. Audio keeps its own timeline and priority. Each finalized media object is one immutable BT object; initialization bytes are also peer-delivered immutable objects. A configuration change creates a new authenticated configuration/init identity and a declared discontinuity. Measure encoder/muxer queue length and timestamps; abort or downshift before thermal/resource exhaustion creates unbounded latency.

Finalize bytes before publishing hashes and a signed descriptor. The source retains the object and injects it into at least one admitted source-rooted peer path. Its own preview is a capture preview, not proof that remote verified A/V output works. Remote output needs the complete peer-to-player test.

## Viewer

Use a normal browser video element backed by Media Source Extensions, or the qualified Managed Media Source equivalent on the applicable browser. The application appends verified fMP4 initialization/media bytes directly from the peer cache; it does not fetch a native HLS media URL, synthesize an HTTP media origin, or depend on an HTTP playlist renderer. Local in-memory media-source handles are output plumbing, not a network media fallback. Browser-managed eviction and append/update sequencing are explicit responsibilities of the adapter.

The verified object cache feeds separate bounded audio and video append queues. Initialization must be verified and configured before dependent media; appends follow presentation/decode timestamps and require a qualified independently decodable boundary after seeking, dropping video or changing configuration. Abort stale append work by generation. Keep a bounded media-source time range and remove old unpinned ranges behind playback. A quota or append/decode error triggers a precise bounded recovery action; it is not converted into an endless network retry.

The playback controller owns playhead, pause intent, buffer policy, live lag and quality. The decoder adapter owns configuration and append/output evidence. A recovered connection supplies useful objects; only the playback controller can choose resume/seek behavior. A/V synchronization follows the shared source timeline and the qualified media element pipeline. Test skew, drift and discontinuities independently: common timestamps alone do not prove sound and picture stay aligned.

After a video failure, do not count audio reserve as video reserve. If audio-only is a chosen degraded mode, continue verified audio and probe a low video tier with a byte/time budget. Promote only after fresh compatible video verifies and actual frames progress. Preserve an already useful path while probing. A failed decoder is not repaired merely by downloading more identical undecodable data.

`requestVideoFrameCallback` or an independently calibrated observer measures presented frame progression; known changing source markers distinguish frozen/repeated frames from healthy motion. Audio needs a calibrated output/loopback or observer in release tests; decoded sample counts alone cannot prove the user hears it. Handle a rejected play request and show a clear sound gesture without covering useful picture.

## Scope and qualification

The schema's muxed/self-contained example is synthetic contract material, not the preferred source profile or proof of a working media file. Actual source fixtures must include verified init plus separate tracks, aligned rendition switching, codec change, truncated/corrupt object, source gap, clock discontinuity and end-of-stream. T012–T016/T020/T033 must prove the full pipeline on every advertised browser/version. The first low tier, 720p and 1080p proposals are qualified separately; high-quality labels require real delivered output and sustained source/device budgets.

Do not resurrect parallel HLS/native/custom playback paths to pass one failing device. Record the incompatibility, decide a genuinely peer-delivered profile through an ADR, and qualify it as a coherent pipeline before expanding the support matrix. Strict P2P and browser-only constraints remain in force.
