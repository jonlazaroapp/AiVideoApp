"""Midnight Prompt Diaries social branding, built from the exact channel bug used in the videos
(studio/src/ManBehindTheScreen.tsx: MoonMark + ChannelBug), then screenshotted with Chrome.
Run: python3 branding/make_branding.py   (outputs PNGs into branding/)"""
import os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
NAME = "Midnight Prompt Diaries"
MINT, INK = "#7dffc4", "#07080b"

# MoonMark from the video: the mint crescent.
MOON = (f'<svg viewBox="0 0 100 100" width="100%" height="100%"><defs><mask id="c"><rect width="100" height="100" fill="#fff"/>'
        f'<circle cx="64" cy="38" r="36" fill="#000"/></mask></defs>'
        f'<circle cx="50" cy="50" r="44" fill="{MINT}" mask="url(#c)"/></svg>')


def bug(k):
    """ChannelBug from the video at scale k (k=1 is the in-video size: 52px moon, 26px text)."""
    return (f'<div style="display:inline-flex;align-items:center;gap:{16 * k}px;padding:{12 * k}px {22 * k}px {12 * k}px {14 * k}px;'
            f'border-radius:999px;background:rgba(0,0,0,.35);border:{1.5 * k}px solid rgba(125,255,196,.35)">'
            f'<div style="width:{52 * k}px;height:{52 * k}px;flex:none">{MOON}</div>'
            f'<div style="color:#fff;font-family:\'Helvetica Neue\',Arial;font-weight:700;font-size:{26 * k}px;'
            f'letter-spacing:{3.5 * k}px;text-transform:uppercase;line-height:1.1;white-space:nowrap">{NAME}</div></div>')


BG = f"background:radial-gradient(ellipse at 50% 45%, #151a24 0%, {INK} 70%)"


def page(w, h, inner, cx=None, cy=None):
    pos = "display:flex;align-items:center;justify-content:center" if cx is None else "position:relative"
    body = inner if cx is None else f'<div style="position:absolute;left:{cx}px;top:{cy}px;transform:translate(-50%,-50%)">{inner}</div>'
    return f'<!doctype html><html><body style="margin:0"><div style="width:{w}px;height:{h}px;{BG};{pos}">{body}</div></body></html>'


def avatar(size):
    """Profile picture: the MoonMark alone, inside the bug's pill styling (dark disc + mint ring)."""
    ring = (f'<div style="width:{size * .78}px;height:{size * .78}px;border-radius:50%;background:rgba(0,0,0,.35);'
            f'border:{size * .012}px solid rgba(125,255,196,.35);display:flex;align-items:center;justify-content:center">'
            f'<div style="width:{size * .5}px;height:{size * .5}px">{MOON}</div></div>')
    return page(size, size, ring)


def shoot(name, html, w, h):
    src = os.path.join(HERE, "src", f"{name}.html")
    os.makedirs(os.path.dirname(src), exist_ok=True)
    with open(src, "w") as f:
        f.write(html)
    out = os.path.join(HERE, f"{name}.png")
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--window-size={w},{h}",
                    f"--screenshot={out}", "file://" + src], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("wrote", out)


if __name__ == "__main__":
    shoot("profile-800", avatar(800), 800, 800)              # TikTok, YouTube, Facebook profile picture
    shoot("youtube-watermark-150", avatar(150), 150, 150)    # YouTube video watermark
    # YouTube 2560x1440: the bug centred in the 1546x423 safe area.
    shoot("youtube-banner-2560x1440", page(2560, 1440, bug(2.6)), 2560, 1440)
    # Facebook 1640x624: centred, a little high so the profile photo (lower left on desktop) never covers it.
    shoot("facebook-cover-1640x624", page(1640, 624, bug(1.55), cx=880, cy=280), 1640, 624)
    # Per-platform export kit.
    kit = os.path.join(HERE, "export")
    jobs = {
        "tiktok": [("tiktok-profile-720.png", avatar(720), 720, 720)],
        "youtube": [("youtube-profile-800.png", avatar(800), 800, 800),
                    ("youtube-banner-2560x1440.png", page(2560, 1440, bug(2.6)), 2560, 1440),
                    ("youtube-watermark-150.png", avatar(150), 150, 150)],
        "facebook": [("facebook-profile-720.png", avatar(720), 720, 720),
                     ("facebook-cover-1640x624.png", page(1640, 624, bug(1.55), cx=880, cy=280), 1640, 624)],
    }
    for folder, items in jobs.items():
        os.makedirs(os.path.join(kit, folder), exist_ok=True)
        for fname, html, w, h in items:
            shoot(os.path.join("export", folder, fname[:-4]), html, w, h)
