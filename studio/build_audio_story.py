"""Build public/mix.wav for the StoryReel template: voice-over + drone + room tone + one
sound effect per scene, placed at the scene's reveal moment (REVEAL_AT in src/StoryReel.tsx).

Usage: python3 build_audio_story.py path/to/voiceover.mp3
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent
VO = Path(sys.argv[1])
FPS = 30
REVEAL_AT = 0.4
OUTDOOR = {"street_night", "forest_road"}

data = json.load(open(ROOT / "src" / "data" / "vo.json"))
plan = json.load(open(ROOT / "src" / "data" / "plan.json"))
words, anchors = data["words"], data["anchors"]
sec = lambda s: round(s * FPS)
starts = [0] + [sec(max(0, words[i]["start"] - 0.25)) for i in anchors] + [sec(words[-1]["end"] + 0.8)]
total = (starts[-1] + sec(5.5)) / FPS
S = [f / FPS for f in starts]

# lavfi sources for each effect (duration-limited)
SFX = {
    "footsteps": [("aevalsrc='0.9*sin(2*PI*70*t)*exp(-25*t)':d=0.3,lowpass=f=300", i * 0.32, 0.9) for i in range(5)],
    "knock": [("aevalsrc='0.9*sin(2*PI*140*t)*exp(-40*t)':d=0.25,lowpass=f=900", i * 0.28, 1.0) for i in range(3)],
    "door_creak": [("aevalsrc='0.3*sin(2*PI*(180+90*sin(2*PI*7*t))*t)*(1-t/1.8)':d=1.8,bandpass=f=400:w=300", 0, 0.8)],
    "whisper": [("anoisesrc=d=2.2:c=pink:a=0.5,bandpass=f=2500:w=1800,volume='0.5+0.5*sin(2*PI*3*t)':eval=frame,afade=t=in:d=0.4,afade=t=out:st=1.6:d=0.6", 0, 0.35)],
    "sting": [("aevalsrc='0.35*(sin(2*PI*110*t)+sin(2*PI*116.5*t)+0.6*sin(2*PI*233*t))*exp(-1.1*t)':d=3.5", 0, 0.9)],
    "static": [("anoisesrc=d=2.5:c=white:a=0.5,highpass=f=1500,lowpass=f=7000,afade=t=out:st=2:d=0.5", 0, 0.22)],
    "thunder": [("anoisesrc=d=3:c=brown:a=0.9,lowpass=f=200,afade=t=in:d=0.05,afade=t=out:st=0.6:d=2.4", 0, 1.0)],
    "phone_buzz": [("aevalsrc='0.4*sin(2*PI*180*t)*gt(sin(2*PI*1.6*t),0)':d=2.4", 0, 0.5)],
    "heartbeat": [("aevalsrc='0.9*sin(2*PI*55*t)*exp(-18*t)':d=0.25,lowpass=f=150", i * 0.8 + k * 0.22, 1.0) for i in range(4) for k in range(2)],
}

events = []  # (lavfi, start seconds, volume)
for i, sc in enumerate(plan["scenes"][:6]):
    d = S[i + 1] - S[i]
    reveal = S[i] + round(d * FPS * REVEAL_AT) / FPS
    # ambience per scene
    if sc.get("set") in OUTDOOR:
        events.append((f"anoisesrc=d={d:.2f}:c=pink:a=0.3,lowpass=f=600,afade=t=in:d=0.5,afade=t=out:st={max(0, d - 0.6):.2f}:d=0.6", S[i], 0.4))
        events.append((f"aevalsrc='0.07*sin(2*PI*4200*t)*(gt(sin(2*PI*14*t),0.6))*(gt(sin(2*PI*0.7*t),0))':d={d:.2f}", S[i], 1.0))
    else:
        events.append((f"anoisesrc=d={d:.2f}:c=pink:a=0.22,lowpass=f=900,afade=t=in:d=0.5,afade=t=out:st={max(0, d - 0.6):.2f}:d=0.6", S[i], 0.3))
    if sc.get("lighting") == "blackout":
        events.append(("aevalsrc='0.8*sin(2*PI*1200*t)*exp(-60*t)':d=0.2", max(0, reveal - 0.2), 0.8))
    for src, off, vol in SFX.get(sc.get("sfx", "none"), []):
        events.append((src, reveal + off, vol))
events.append(("anoisesrc=d=0.35:c=white:a=0.8,highpass=f=800,afade=t=out:st=0.05:d=0.3", S[6], 0.6))

inputs = ["-i", str(VO)]
drone = (f"aevalsrc='0.12*sin(2*PI*55*t)+0.1*sin(2*PI*55.7*t)+0.05*sin(2*PI*82.4*t)':d={total:.2f},"
         f"volume='0.6+0.4*t/{total:.2f}':eval=frame,afade=t=in:d=2,afade=t=out:st={total-2.5:.2f}:d=2.5")
inputs += ["-f", "lavfi", "-i", drone]
for src, _, _ in events:
    inputs += ["-f", "lavfi", "-i", src]

parts = ["[0:a]aresample=48000,volume=1.6[vo]", "[1:a]aresample=48000,volume=0.9[dr]"]
labels = ["[vo]", "[dr]"]
for k, (_, t, vol) in enumerate(events, start=2):
    ms = int(t * 1000)
    parts.append(f"[{k}:a]aresample=48000,volume={vol},adelay={ms}|{ms}[e{k}]")
    labels.append(f"[e{k}]")
parts.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:duration=longest,"
             f"atrim=0:{total:.3f},alimiter=limit=0.9,loudnorm=I=-14:TP=-1.5:LRA=11[out]")

out = ROOT / "public" / "mix.wav"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(parts),
                "-map", "[out]", "-ac", "2", "-ar", "48000", str(out)], check=True)
print(f"mix.wav: {total:.1f}s, {len(events)} effects")
