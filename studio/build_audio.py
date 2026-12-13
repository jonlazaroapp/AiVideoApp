"""Build public/mix.wav: voiceover + drone + synthesized SFX, timed to the scene cuts.

Scene timing mirrors src/ManBehindTheScreen.tsx (anchors, 30 fps rounding).
Usage: python3 build_audio.py [path/to/voiceover.mp3]
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent
VO = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "audio-src" / "vo_take1.mp3"
FPS = 30

data = json.load(open(ROOT / "src" / "data" / "vo.json"))
words, anchors = data["words"], data["anchors"]
sec = lambda s: round(s * FPS)
starts = [0] + [sec(max(0, words[i]["start"] - 0.25)) for i in anchors] + [sec(words[-1]["end"] + 0.8)]
total = (starts[-1] + sec(5.5)) / FPS
S = [f / FPS for f in starts]  # scene start seconds
d4 = S[4] - S[3]

# (label, lavfi source, start seconds, volume)
sfx = [
    ("tv_on",   "aevalsrc='0.4*sin(2*PI*(9000+3000*t)*t)*exp(-6*t)':d=0.5", 8 / FPS, 0.5),
    ("static1", "anoisesrc=d=6:c=white:a=0.5,highpass=f=1500,lowpass=f=7000,afade=t=out:st=5:d=1", 8 / FPS, 0.22),
    ("room",    f"anoisesrc=d={S[5]-S[1]:.2f}:c=pink:a=0.25,lowpass=f=900,afade=t=in:d=1,afade=t=out:st={S[5]-S[1]-1:.2f}:d=1", S[1], 0.35),
    ("crickets", f"aevalsrc='0.08*sin(2*PI*4200*t)*(gt(sin(2*PI*14*t),0.6))*(gt(sin(2*PI*0.7*t),0))':d={S[2]-S[1]+1.5:.2f},afade=t=out:st={S[2]-S[1]:.2f}:d=1.2", S[1], 1.0),
]
# footsteps crossing the doorway (scene 3)
for i in range(4):
    sfx.append((f"step{i}", "aevalsrc='0.9*sin(2*PI*70*t)*exp(-25*t)':d=0.3,lowpass=f=300", S[2] + 1.4 + i * 0.27, 0.9))
sfx += [
    ("creak",   "aevalsrc='0.3*sin(2*PI*(180+90*sin(2*PI*7*t))*t)*(1-t/1.6)':d=1.6,bandpass=f=400:w=300", S[3] + d4 * 0.42, 0.7),
    ("tv_off",  "aevalsrc='0.8*sin(2*PI*1200*t)*exp(-60*t)':d=0.2", S[4] + 1.5, 0.8),
    ("sting",   "aevalsrc='0.35*(sin(2*PI*110*t)+sin(2*PI*116.5*t)+0.6*sin(2*PI*233*t))*exp(-1.1*t)':d=3.5", S[4] + 1.5 + 1.2, 0.9),
    ("pop",     "anoisesrc=d=0.35:c=white:a=0.8,highpass=f=800,afade=t=out:st=0.05:d=0.3", S[6] + 2.6, 0.6),
]

inputs = ["-i", str(VO)]
# drone: two detuned low sines + brown noise, swelling over the whole piece
drone = (f"aevalsrc='0.12*sin(2*PI*55*t)+0.1*sin(2*PI*55.7*t)+0.05*sin(2*PI*82.4*t)':d={total:.2f},"
         f"volume='0.6+0.4*t/{total:.2f}':eval=frame,afade=t=in:d=2,afade=t=out:st={total-2.5:.2f}:d=2.5")
inputs += ["-f", "lavfi", "-i", drone]
for _, src, _, _ in sfx:
    inputs += ["-f", "lavfi", "-i", src]

parts = ["[0:a]aresample=48000,volume=1.6,adelay=0|0[vo]", "[1:a]aresample=48000,volume=0.9[dr]"]
labels = ["[vo]", "[dr]"]
for i, (name, _, t, vol) in enumerate(sfx, start=2):
    ms = int(t * 1000)
    parts.append(f"[{i}:a]aresample=48000,volume={vol},adelay={ms}|{ms}[{name}]")
    labels.append(f"[{name}]")
parts.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:duration=longest,"
             f"atrim=0:{total:.3f},alimiter=limit=0.9,loudnorm=I=-14:TP=-1.5:LRA=11[out]")

out = ROOT / "public" / "mix.wav"
cmd = ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(parts),
       "-map", "[out]", "-ac", "2", "-ar", "48000", str(out)]
subprocess.run(cmd, check=True)
print(f"scene starts (s): {[round(s, 2) for s in S]}  total: {total:.2f}s  -> {out}")
