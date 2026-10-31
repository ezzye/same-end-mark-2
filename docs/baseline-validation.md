# Documentation baseline validation

Date: 31 October 2026. Scope: this documentation repository, reviewed against pinned Mark 1 commit `762cf3dc667afa4377e3b559cd3218c83084d42a` and scoped historical records. No Mark 2 application, physical browser, internet device, network handover or live TURN service was tested or changed during this work.

The offline validator checks all eight JSON Schema 2020-12 definitions and their synthetic examples; schema/semantic invalid-input controls; one public RFC 8032-key Ed25519/RFC 8785 head vector with message, signature and wrong-key rejection; relative documentation links; unique requirement, planned-test and evidence IDs; complete acceptance/architecture traceability mappings; and limited textual privacy lint. The capability grant is a structural synthetic example with a deliberately invalid authentication signature. The real signing vector's media/config hashes are synthetic and do not resolve to actual encoded content.

Independent review covered historical evidence scope, strict P2P/browser-only constraints, the selected media pipeline, transport pooling and slot closure, source authenticity, resource accounting, network limitations and test oracles. Review corrections included making native/stock-client interoperability conditional, avoiding per-object connection/channel creation, requiring an ordered FIN barrier across independent channels, and separating source capability, encoded reserve, video output and sound.

The validation does **not** prove full security parsing, stateful chain/fork/revocation handling, authority operations, peer authentication, the binary session adapter, actual BT interoperability, media encoding/decoding, audibility, HD quality, scaling, restricted networks, handover, certificate automation or ordinary TURN fallback. Those remain planned G1–G6 acceptance work. A privacy lint pass is not a guarantee that arbitrary future files contain no secret; review changes before publication.

Runtime evidence is deliberately unchanged: E011 is the historical reported bounded forced-relay picture test, E012 records failed ordinary relay attempts, and E021–E023 are scoped owner observations. None is a Mark 2 result. Forty requirements map to thirty-three future tests; every result remains planned or conditionally applicable. The generated test-result example is explicitly `planned`.

Run the repeatable check from the repository root:

```sh
.local/venv/bin/python tools/validate_docs.py
```

The final checker summary is recorded below after all documents are present. Development dependencies are pinned in `requirements-dev.txt`; first-time dependency installation needs package-registry access, while the check itself is offline. Local private artifacts and usage records are ignored by Git and were excluded from publication.

Final offline check: **PASS** — 8 schemas/examples, 18 invalid-input controls, 4 signature checks, 30 Markdown documents, 40 traceability rows, 40 requirements, 33 planned test cases, 23 historical evidence records and 50 privacy-scanned documentation/data artifacts. This summary describes documentation checks only. The final Git revision and private repository link identify the published artifact.
