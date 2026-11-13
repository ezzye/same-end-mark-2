#!/usr/bin/env python3
"""Rebuild only the author-created test WAV; no browser, keys, or network."""
import json, pathlib, subprocess, tempfile, wave
HERE = pathlib.Path(__file__).resolve().parent
spec = json.loads((HERE / 'fixtures/editorial/spoken-source-truth.json').read_text())
out = HERE / 'fixtures/editorial/spoken-source.wav'
rate = 16000
with tempfile.TemporaryDirectory(prefix='same-end-spoken-') as tmp:
    pcm = bytearray(spec['durationSeconds'] * rate * 2)
    for index, segment in enumerate(spec['segments']):
        aiff = pathlib.Path(tmp) / f'{index}.aiff'
        wav = pathlib.Path(tmp) / f'{index}.wav'
        subprocess.run(['/usr/bin/say', '-v', spec['voice'], '-r', str(spec['rateWordsPerMinute']), '-o', str(aiff), segment['text']], check=True, timeout=30)
        subprocess.run(['/opt/homebrew/bin/ffmpeg', '-v', 'error', '-y', '-i', str(aiff), '-ac', '1', '-ar', str(rate), '-c:a', 'pcm_s16le', str(wav)], check=True, timeout=30)
        with wave.open(str(wav), 'rb') as source:
            assert (source.getnchannels(), source.getsampwidth(), source.getframerate()) == (1, 2, rate)
            data = source.readframes(source.getnframes())
        start = segment['startSeconds'] * rate * 2
        stop = start + len(data)
        assert stop <= len(pcm) and (index + 1 == len(spec['segments']) or stop <= spec['segments'][index + 1]['startSeconds'] * rate * 2)
        pcm[start:stop] = data
with wave.open(str(out), 'wb') as result:
    result.setnchannels(1); result.setsampwidth(2); result.setframerate(rate); result.writeframes(pcm)
