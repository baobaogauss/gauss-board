# -*- coding: utf-8 -*-
"""
Gauss Board - Persistent VieNeu TTS worker (preset voice "Hải Đăng").

Protocol (one JSON object per line on stdin / stdout, UTF-8):
  -> {"id": "...", "text": "...", "voice": "Hải Đăng", "out": "C:/.../x.wav"}
  <- {"id": "...", "ok": true, "duration": 3.42}
  <- {"id": "...", "ok": false, "error": "..."}
The first line emitted is {"ready": true, "voices": [...]} once the model is loaded.
All library chatter is redirected to stderr so stdout stays a clean protocol channel.
"""
import json
import sys
import wave

_real_stdout = sys.stdout
sys.stdout = sys.stderr
try:
    sys.stdin.reconfigure(encoding="utf-8")
    _real_stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def emit(obj):
    _real_stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    _real_stdout.flush()


def main():
    import numpy as np
    import vieneu

    tts = vieneu.Vieneu(mode="v3turbo", device="cpu", precision="int8")
    try:
        voices = [v[1] for v in tts.list_preset_voices()]
    except Exception:
        voices = []
    sample_rate = int(getattr(tts, "sample_rate", 24000) or 24000)
    voice_cache = {}
    emit({"ready": True, "voices": voices, "sampleRate": sample_rate})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            if req.get("cmd") == "quit":
                break
            text = (req.get("text") or "").strip()
            out = req["out"]
            voice_name = req.get("voice") or "Hải Đăng"
            if not text:
                raise ValueError("empty text")
            if voice_name not in voice_cache:
                voice_cache[voice_name] = tts.get_preset_voice(voice_name)
            audio = tts.infer(text, voice=voice_cache[voice_name])
            audio = np.asarray(audio, dtype=np.float32).reshape(-1)
            audio = np.clip(audio, -1.0, 1.0)
            pcm = (audio * 32767.0).astype("<i2")
            with wave.open(out, "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(sample_rate)
                wf.writeframes(pcm.tobytes())
            emit({"id": req_id, "ok": True, "duration": float(len(pcm)) / sample_rate})
        except Exception as exc:  # noqa: BLE001
            emit({"id": req_id, "ok": False, "error": str(exc)})


if __name__ == "__main__":
    main()
