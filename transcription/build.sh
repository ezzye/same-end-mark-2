#!/bin/bash
set -euo pipefail
# Set WHISPER_REPO to a checkout containing the commit and EMSDK to an activated
# Emscripten 6.0.13 installation. CMake 3.31.6 must be on PATH.
commit=4da27c41cebadb3cbbcd2563e9c7cbc8d84bdcad
here=$(cd "$(dirname "$0")" && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/same-end-asr-build.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
: "${WHISPER_REPO:?Set WHISPER_REPO}"
: "${EMSDK:?Set EMSDK}"
git -C "$WHISPER_REPO" archive "$commit" | tar -x -C "$scratch"
python3 - "$scratch/CMakeLists.txt" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1]); s = p.read_text()
for line in ('set(CMAKE_C_FLAGS   "${CMAKE_C_FLAGS}   -pthread")', 'set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -pthread")'):
    if s.count(line) != 1: raise SystemExit('Expected upstream pthread flag not found exactly once')
    s = s.replace(line, '# Same End: single-thread WebAssembly')
p.write_text(s)
PY
# SDK activation remains local to the SDK directory and this shell.
source "$EMSDK/emsdk_env.sh" >/dev/null 2>&1
# Release assertions still contain source paths. Map those paths so the same
# pinned toolchain can reproduce the assets from different checkout locations.
flags="-msimd128 -ffile-prefix-map='$scratch'=whisper.cpp -ffile-prefix-map='$here'=transcription"
# macOS may pass /tmp or /var through CMake even when TMPDIR starts /private.
if [[ "$scratch" == /private/* ]]; then
    flags="$flags -ffile-prefix-map='${scratch#/private}'=whisper.cpp"
fi
emcmake cmake -S "$here" -B "$scratch/build" -DWHISPER_SOURCE="$scratch" -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS="$flags" -DCMAKE_CXX_FLAGS="$flags"
cmake --build "$scratch/build" --target same-end-asr -j 4
node - "$scratch/build/same-end-asr.js" "$scratch/build/same-end-asr.wasm" <<'JS'
const fs = require('fs');
const create = require(process.argv[2]);
(async () => {
  const m = await create({wasmBinary: fs.readFileSync(process.argv[3])});
  for (const name of ['_malloc', '_free', '_asr_init', '_asr_transcribe', '_asr_transcribe_with_hints', '_asr_result', '_asr_error', '_asr_destroy', 'UTF8ToString']) {
    if (typeof m[name] !== 'function') throw new Error(`Missing ABI function ${name}`);
  }
  if (!(m.HEAPU8 instanceof Uint8Array) || !(m.HEAPF32 instanceof Float32Array)) throw new Error('Missing heap views');
  if (m.HEAPU8.buffer instanceof SharedArrayBuffer) throw new Error('Unexpected shared memory');
  if (m._asr_transcribe(0, 0) === 0 || !m.UTF8ToString(m._asr_error())) throw new Error('Invalid-input error contract failed');
  if (m._asr_transcribe_with_hints(0, 0, 0, 0) === 0 || !m.UTF8ToString(m._asr_error())) throw new Error('Invalid hinted-input error contract failed');
  m._asr_destroy();
  console.log('ASR ABI smoke check passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
JS
mkdir -p "$here/vendor"
cp "$scratch/build/same-end-asr.js" "$scratch/build/same-end-asr.wasm" "$here/vendor/"
shasum -a 256 "$here/vendor/same-end-asr.js" "$here/vendor/same-end-asr.wasm"
