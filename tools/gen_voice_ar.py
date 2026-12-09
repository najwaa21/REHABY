"""Generate the Egyptian-Arabic voice clips for Rehaby.

Engines:
  edge        Microsoft Edge neural TTS (edge-tts), voice ar-EG-SalmaNeural — free
  elevenlabs  ElevenLabs (higher quality), needs ELEVENLABS_API_KEY

Texts are read from js/i18n.js (the Arabic dictionary), so the audio always
matches what the app shows. Output: assets/voice/ar/<key>.mp3 + manifest.json

    python tools/gen_voice_ar.py            # generate missing clips
    python tools/gen_voice_ar.py --force    # regenerate everything
    python tools/gen_voice_ar.py --voice ar-EG-ShakirNeural --force

  ElevenLabs:
    python tools/gen_voice_ar.py --find                       # Egyptian voices in the library
    python tools/gen_voice_ar.py --add OWNER_ID/VOICE_ID      # add one to your voices
    python tools/gen_voice_ar.py --engine elevenlabs --voice-id ID --only coach.harder --force   # test one
    python tools/gen_voice_ar.py --engine elevenlabs --voice-id ID --force                      # all 52
"""
import argparse
import asyncio
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "voice" / "ar"

HAND_EX = ["fruit", "bread", "grape", "tea", "key", "money"]
FACE_EX = ["smile", "brow", "eye", "pucker", "jaw", "puff"]

# Keys spoken by the app, exactly as the app passes them to say().
STATIC = (
    [f"calib.{m}.t" for m in ["open", "close", "open2", "close2", "pinch"]]
    + [f"fcalib.{m}.t" for m in ["rest", "smile", "brow", "eye", "pucker", "jaw", "puff"]]
    + ["calib.warn.rom", "calib.warn.pinch", "fcalib.warn.smile"]
    + [f"face.{m}.go" for m in FACE_EX]
    + [f"coach.{m}" for m in ["harder", "gripEasier", "slower", "noWorries", "fatigue"]]
    + [f"coach.{m}.face" for m in ["harder", "gripEasier", "slower", "noWorries", "fatigue"]]
    + [f"comp.{m}" for m in ["shoulder", "lean", "shift", "forward", "head"]]
    + ["mouse.toast", "calib.needCam"]
)

# Spoken wording where the on-screen text has symbols or live numbers.
SPOKEN = {
    "mouse.toast": "اضغط بالماوس عشان تقفل إيدك، وحرّك العجلة عشان تلف الرسغ، والأرقام من واحد لخمسة للصوابع.",
    "calib.done": "تمام! خلصنا المعايرة، يلا بينا على التمارين.",
    "fcalib.done": "تمام! خلصنا معايرة الوش، يلا بينا على التمارين.",
}
# Keys triggered by key (their display text contains a live number).
DYNAMIC = ["calib.done", "fcalib.done"]


def load_ar() -> dict:
    src = (ROOT / "js" / "i18n.js").read_text(encoding="utf-8")
    block = src[src.index("  ar: {"):]
    block = block[: block.index("\n  },")]
    pairs = re.findall(r"^\s*'([^']+)': '((?:[^'\\]|\\.)*)',\s*$", block, re.M)
    return {k: v.replace("\\'", "'") for k, v in pairs}


def speakable(text: str) -> str:
    t = text
    t = re.sub(r"\s*[—·]\s*", "، ", t).replace("≈", "حوالي ")
    t = t.replace("...", "…").replace("«", "").replace("»", "")
    t = re.sub(r"\s+", " ", t).strip()
    if not re.search(r"[.!؟?…]$", t):
        t += "."
    return t


# ---------------------------------------------------------------- engines
async def synth_edge(text: str, path: Path, args):
    import edge_tts

    await edge_tts.Communicate(text, args.voice, rate=args.rate).save(str(path))


EL_API = "https://api.elevenlabs.io"


def el_key() -> str:
    k = os.environ.get("ELEVENLABS_API_KEY") or os.environ.get("ELEVEN_API_KEY")
    if not k and sys.platform == "win32":  # saved with setx / user env, but this process started earlier
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as h:
                k = winreg.QueryValueEx(h, "ELEVENLABS_API_KEY")[0]
        except OSError:
            k = None
    if not k:
        sys.exit("Set ELEVENLABS_API_KEY first (see README).")
    return k


def el_request(method: str, url: str, body=None, accept="application/json"):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(EL_API + url, data=data, method=method)
    req.add_header("xi-api-key", el_key())
    req.add_header("Accept", accept)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"ElevenLabs {e.code}: {e.read().decode(errors='replace')[:400]}")


def el_find():
    """List Egyptian-Arabic voices from the public Voice Library."""
    q = urllib.parse.urlencode({"language": "ar", "accent": "egyptian", "page_size": 30, "sort": "usage_character_count_1y"})
    res = json.loads(el_request("GET", f"/v1/shared-voices?{q}"))
    voices = res.get("voices", [])
    if not voices:
        print("No Egyptian voices found in the library.")
    for v in voices:
        print(f"{v['public_owner_id']}/{v['voice_id']}  {v.get('name')!r:28}  {v.get('gender','')}, {v.get('age','')}, {v.get('accent','')}  — {(v.get('description') or '')[:70]}")
    print("\nAdd one to your library:  python tools/gen_voice_ar.py --add OWNER_ID/VOICE_ID")


def el_add(spec: str):
    owner, vid = spec.split("/", 1)
    res = json.loads(el_request("POST", f"/v1/voices/add/{owner}/{vid}", {"new_name": "Rehaby Egyptian"}))
    print("Added to your voices. Use: --voice-id", res.get("voice_id", vid))


async def synth_eleven(text: str, path: Path, args):
    body = {
        "text": text,
        "model_id": args.model,
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.8, "style": 0.25, "use_speaker_boost": True, "speed": 0.92},
    }
    if args.model in ("eleven_v3", "eleven_turbo_v2_5", "eleven_flash_v2_5"):
        body["language_code"] = "ar"
    url = f"/v1/text-to-speech/{args.voice_id}?output_format=mp3_44100_128"
    audio = await asyncio.to_thread(el_request, "POST", url, body, "audio/mpeg")
    path.write_bytes(audio)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", choices=["edge", "elevenlabs"], default="edge")
    ap.add_argument("--voice", default="ar-EG-SalmaNeural", help="edge voice")
    ap.add_argument("--rate", default="-8%", help="edge speaking rate")  # a little slower: clearer for patients
    ap.add_argument("--voice-id", help="ElevenLabs voice id (from --find / --add)")
    ap.add_argument("--model", default="eleven_multilingual_v2", help="ElevenLabs model (eleven_multilingual_v2 | eleven_v3)")
    ap.add_argument("--find", action="store_true", help="ElevenLabs: list Egyptian voices in the Voice Library")
    ap.add_argument("--add", metavar="OWNER/VOICE", help="ElevenLabs: add a library voice to your voices")
    ap.add_argument("--only", help="comma-separated keys to (re)generate, e.g. for a quick test")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    if args.find:
        return el_find()
    if args.add:
        return el_add(args.add)
    if args.engine == "elevenlabs" and not args.voice_id:
        sys.exit("--voice-id is required for ElevenLabs (use --find, then --add).")
    synth = synth_eleven if args.engine == "elevenlabs" else synth_edge
    only = set(args.only.split(",")) if args.only else None

    ar = load_ar()
    jobs = []  # (key, display text the app says (match), spoken text)
    for k in STATIC:
        jobs.append((k, ar[k], SPOKEN.get(k, ar[k])))
    for ex in HAND_EX + FACE_EX:
        shown = f"{ar[f'ex.{ex}.t']}: {ar[f'ex.{ex}.s']}"  # same string main.js toasts
        jobs.append((f"start.{ex}", shown, f"{ar[f'ex.{ex}.t']}. {ar[f'ex.{ex}.s']}"))
    for k in DYNAMIC:
        jobs.append((k, None, SPOKEN[k]))

    OUT.mkdir(parents=True, exist_ok=True)
    voice_name = f"elevenlabs:{args.voice_id}:{args.model}" if args.engine == "elevenlabs" else f"edge:{args.voice}"
    manifest = {"voice": voice_name, "clips": {}}
    sem = asyncio.Semaphore(2 if args.engine == "elevenlabs" else 4)

    async def run(key, match, spoken):
        path = OUT / f"{key}.mp3"
        todo = (only is None or key in only) and (args.force or not path.exists() or path.stat().st_size < 1000)
        if todo:
            async with sem:
                await synth(speakable(spoken), path, args)
            print("  ✓", key)
        manifest["clips"][key] = {"file": f"{key}.mp3", "match": match, "spoken": speakable(spoken)}

    await asyncio.gather(*(run(*j) for j in jobs))
    manifest["clips"] = dict(sorted(manifest["clips"].items()))
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(manifest['clips'])} clips → {OUT}")


if __name__ == "__main__":
    asyncio.run(main())
