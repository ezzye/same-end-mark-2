// Pinned public model/runtime data. Models are split below the Function URL response limit.
export const ASR_MODEL = Object.freeze({
  "bytes": 32166155,
  "sha256": "c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b",
  "parts": [
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-00.bin",
      "bytes": 4194304,
      "sha256": "1f1ac551e2d7b6d974ca05cbf557173d9d161619e0368dad0845b9df81e9849f"
    },
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-01.bin",
      "bytes": 4194304,
      "sha256": "d15a8bfbe7a1223285bcd6aeb261a5d1cf006baf0e096b82e64cfbaa421ed223"
    },
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-02.bin",
      "bytes": 4194304,
      "sha256": "4db565001e5e20306eb0575851170254e8059d5c11a8d1450fda084c5acd31a9"
    },
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-03.bin",
      "bytes": 4194304,
      "sha256": "706a21acb580dd31617af05abe85a515a2c6880734afc73c5988302256b7e3b8"
    },
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-04.bin",
      "bytes": 4194304,
      "sha256": "74e92edb8164a6cb6cc2b03dc87101d6c5483d93224176c95f579ffc95311556"
    },
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-05.bin",
      "bytes": 4194304,
      "sha256": "aa9fce4a96bcb68b2609851f5eac9b3d3969beda335d5335b33b7ab22fbf1dda"
    },
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-06.bin",
      "bytes": 4194304,
      "sha256": "23ee3abb18edbedc258eb484b156de15eb72ddc95081965c0b93c6819a06f89d"
    },
    {
      "path": "/asr/tiny-en-q5_1-c77c5766-07.bin",
      "bytes": 2806027,
      "sha256": "6bcf1b0548c0fa373cd6f690da1fa911130c68a03eff6a01c4c9c19e283aac32"
    }
  ]
});
export const ASR_RUNTIME = Object.freeze({
  "script": "/asr/same-end-asr-9331b0cd503a.js",
  "wasm": "/asr/same-end-asr-7380023d6c17.wasm",
  "worker": "/asr/transcription-worker-v2.js",
  "worklet": "/asr/transcription-audio-worklet-v1.js"
});
export const LEGACY_ASR_WORKER = "/asr/transcription-worker-v1.js";
export const ASR_HTTP_ASSETS = Object.freeze({
  [ASR_RUNTIME.script]: {
    "mime": "text/javascript; charset=utf-8",
    "bytes": 11668,
    "sha256": "9331b0cd503a8f36c6bb962ad2b373793dc42f7e7e91cd3f2c1c68bcb0a00432",
    "vendor": "same-end-asr.js"
  },
  [ASR_RUNTIME.wasm]: {
    "mime": "application/wasm",
    "bytes": 1228122,
    "sha256": "7380023d6c177b663be26c7e497610499b87814926c9977de581597f58d91bf9",
    "vendor": "same-end-asr.wasm"
  },
  // Cached v1 worker code still needs its original fingerprinted runtime.
  "/asr/same-end-asr-7aa36f392106.js": {
    "mime": "text/javascript; charset=utf-8",
    "bytes": 11614,
    "sha256": "7aa36f392106d2902734321aa09636379c8d50840385e3bf1c6684abe5c8f5f2",
    "vendor": "legacy-v1/same-end-asr.js"
  },
  "/asr/same-end-asr-f6b7434fe7ba.wasm": {
    "mime": "application/wasm",
    "bytes": 1228142,
    "sha256": "f6b7434fe7bade5ed76d5604bda3b8f1b804d92bf6857c70eebe8a2b51252f0f",
    "vendor": "legacy-v1/same-end-asr.wasm"
  },
  [ASR_RUNTIME.worker]: {
    "mime": "text/javascript; charset=utf-8"
  },
  [LEGACY_ASR_WORKER]: {
    "mime": "text/javascript; charset=utf-8",
    "bytes": 8856,
    "sha256": "f99016ec9556fe1ea3100dcef0e83a48616c12cf772d03034ca3ca578e18e4a8",
    "vendor": "legacy-v1/transcription-worker-v1.js"
  },
  [ASR_RUNTIME.worklet]: {
    "mime": "text/javascript; charset=utf-8"
  },
  "/asr/tiny-en-q5_1-c77c5766-00.bin": {
    "mime": "application/octet-stream",
    "bytes": 4194304,
    "sha256": "1f1ac551e2d7b6d974ca05cbf557173d9d161619e0368dad0845b9df81e9849f"
  },
  "/asr/tiny-en-q5_1-c77c5766-01.bin": {
    "mime": "application/octet-stream",
    "bytes": 4194304,
    "sha256": "d15a8bfbe7a1223285bcd6aeb261a5d1cf006baf0e096b82e64cfbaa421ed223"
  },
  "/asr/tiny-en-q5_1-c77c5766-02.bin": {
    "mime": "application/octet-stream",
    "bytes": 4194304,
    "sha256": "4db565001e5e20306eb0575851170254e8059d5c11a8d1450fda084c5acd31a9"
  },
  "/asr/tiny-en-q5_1-c77c5766-03.bin": {
    "mime": "application/octet-stream",
    "bytes": 4194304,
    "sha256": "706a21acb580dd31617af05abe85a515a2c6880734afc73c5988302256b7e3b8"
  },
  "/asr/tiny-en-q5_1-c77c5766-04.bin": {
    "mime": "application/octet-stream",
    "bytes": 4194304,
    "sha256": "74e92edb8164a6cb6cc2b03dc87101d6c5483d93224176c95f579ffc95311556"
  },
  "/asr/tiny-en-q5_1-c77c5766-05.bin": {
    "mime": "application/octet-stream",
    "bytes": 4194304,
    "sha256": "aa9fce4a96bcb68b2609851f5eac9b3d3969beda335d5335b33b7ab22fbf1dda"
  },
  "/asr/tiny-en-q5_1-c77c5766-06.bin": {
    "mime": "application/octet-stream",
    "bytes": 4194304,
    "sha256": "23ee3abb18edbedc258eb484b156de15eb72ddc95081965c0b93c6819a06f89d"
  },
  "/asr/tiny-en-q5_1-c77c5766-07.bin": {
    "mime": "application/octet-stream",
    "bytes": 2806027,
    "sha256": "6bcf1b0548c0fa373cd6f690da1fa911130c68a03eff6a01c4c9c19e283aac32"
  },
  "/asr/NOTICE.txt": {
    "mime": "text/plain; charset=utf-8"
  }
});
