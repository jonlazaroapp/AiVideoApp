// Thumbnails for the StoryReel video: a still from one scene (at the moment the ghost is showing),
// a big hook caption and the channel branding. Two formats:
//   Thumbnail      1080×1920  (Shorts / Reels cover)
//   ThumbnailWide  1280×720   (YouTube thumbnail, channel pages, Facebook)
import React from "react";
import { AbsoluteFill, Sequence, Img, staticFile } from "remotion";
import { Scene, starts, plan, C, MoonMark, channel, REVEAL_AT } from "./StoryReel";

// bg: a 1080×1920 picture in public/ (e.g. a clean frame of an older video) used instead of a StoryReel scene;
// bgFocus: the point of that picture to frame like a scene's character+ghost point (540, 820).
export type ThumbProps = { text: string; highlight?: string; scene?: number; tag?: string; bg?: string; bgFocus?: [number, number]; bgZoom?: number; bgFocusWide?: [number, number]; bgZoomWide?: number; bgBright?: number };
export const thumbDefaults: ThumbProps = { text: "Wala siyang ulo", highlight: "ulo", scene: -1, tag: "Kwentong Katatakutan" };

const Picture: React.FC<{ p: ThumbProps; i: number; wide?: boolean }> = ({ p, i, wide }) => {
  if (!p.bg) return <SceneStill i={i} />;
  const [fx, fy] = (wide && p.bgFocusWide) || p.bgFocus || [540, 820];
  return <Img src={staticFile(p.bg)} style={{ position: "absolute", left: 540 - fx, top: 820 - fy, width: 1080, height: 1920, filter: `brightness(${p.bgBright ?? 1})` }} />;
};

// Picks the scene: the requested one, else the scariest scene that has a ghost.
export function pickScene(want?: number) {
  const n = Math.min(6, plan.scenes.length);
  if (want !== undefined && want >= 0 && want < n) return want;
  for (const i of [4, 3, 2, 5, 1, 0]) if (i < n && plan.scenes[i].entity?.kind && plan.scenes[i].entity.kind !== "none") return i;
  return Math.min(4, n - 1);
}
// Frame inside the scene where the ghost is fully visible.
function sceneFrame(i: number) {
  const d = Math.max(1, starts[i + 1] - starts[i]);
  const R = Math.round(d * REVEAL_AT);
  const reveal = plan.scenes[i].entity?.reveal;
  const f = reveal === "vanish" ? R - 10 : reveal === "flash" ? R + 12 : R + 30;
  return { d, f: Math.max(0, Math.min(d - 1, f)) };
}

const SceneStill: React.FC<{ i: number }> = ({ i }) => {
  const { d, f } = sceneFrame(i);
  return (
    <Sequence from={-f} durationInFrames={d + f}>
      <Scene spec={plan.scenes[i]} d={d} idx={i} still />
    </Sequence>
  );
};

const clean = (w: string) => w.replace(/[^\p{L}\p{N}-]/gu, "").toUpperCase();
function lines(text: string, maxChars: number) {
  const words = text.trim().toUpperCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const out: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    if (cur.length && [...cur, w].join(" ").length > maxChars) { out.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

const Headline: React.FC<{ text: string; highlight?: string; maxChars: number; width: number; height: number; maxSize: number; align: "center" | "left" }> = ({ text, highlight, maxChars, width, height, maxSize, align }) => {
  const ls = lines(text, maxChars);
  const longest = Math.max(4, ...ls.map((l) => l.join(" ").length));
  const size = Math.min(maxSize, width / (longest * 0.52), height / (ls.length * 1.0));
  const hl = new Set(String(highlight || "").split(/\s+/).map(clean).filter(Boolean));
  return (
    <div style={{ transform: "rotate(-2.5deg)", textAlign: align, lineHeight: 0.98 }}>
      {ls.map((l, k) => (
        <div key={k} style={{ fontFamily: "Impact, 'Arial Black', sans-serif", fontSize: size, letterSpacing: 1, whiteSpace: "nowrap" }}>
          {l.map((w, j) => {
            const on = hl.has(clean(w));
            return (
              <span key={j} style={{
                color: on ? "#ff2a2a" : "#ffffff",
                WebkitTextStroke: `${Math.round(size * 0.09)}px #050506`, paintOrder: "stroke fill",
                textShadow: on ? `0 0 ${size * 0.35}px rgba(255,30,30,.75), 0 ${size * 0.06}px 0 #050506` : `0 ${size * 0.06}px 0 #050506, 0 0 ${size * 0.3}px rgba(0,0,0,.8)`,
              }}>{w}{j < l.length - 1 ? " " : ""}</span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

const Brand: React.FC<{ scale: number }> = ({ scale }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 16 * scale, padding: `${12 * scale}px ${26 * scale}px ${12 * scale}px ${14 * scale}px`, borderRadius: 999, background: "rgba(5,5,8,.72)", border: `${2 * scale}px solid rgba(125,255,196,.55)`, boxShadow: "0 0 30px rgba(125,255,196,.25)" }}>
    <MoonMark size={58 * scale} />
    <div style={{ color: "#fff", fontFamily: "Helvetica Neue, Arial", fontWeight: 800, fontSize: 30 * scale, letterSpacing: 4 * scale, textTransform: "uppercase", whiteSpace: "nowrap" }}>{channel.name || "Midnight Prompt Diaries"}</div>
  </div>
);
const Tag: React.FC<{ text?: string; scale: number }> = ({ text, scale }) => text ? (
  <div style={{ display: "inline-block", background: "#e0141e", color: "#fff", fontFamily: "Helvetica Neue, Arial", fontWeight: 900, fontSize: 30 * scale, letterSpacing: 3 * scale, textTransform: "uppercase", padding: `${8 * scale}px ${18 * scale}px`, transform: "rotate(-2.5deg)", boxShadow: "0 6px 0 #050506" }}>{text}</div>
) : null;
const Vignette: React.FC<{ strength?: number }> = ({ strength = 0.85 }) => (
  <AbsoluteFill style={{ background: `radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,${strength}) 100%)` }} />
);

export const Thumbnail: React.FC<ThumbProps> = (p) => {
  const i = pickScene(p.scene);
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `translateY(-150px) scale(${p.bg ? p.bgZoom ?? 1 : 1.35})`, transformOrigin: "50% 36%", filter: "saturate(1.25) contrast(1.12) brightness(1.15)" }}><Picture p={p} i={i} /></AbsoluteFill>
      <Vignette />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.7) 0%, transparent 16%, transparent 52%, rgba(0,0,0,.78) 66%, rgba(0,0,0,.92) 100%)" }} />
      <div style={{ position: "absolute", top: 110, left: 0, right: 0, display: "flex", justifyContent: "center" }}><Brand scale={1} /></div>
      <div style={{ position: "absolute", top: 1130, left: 40, right: 40, display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
        <Tag text={p.tag} scale={1.1} />
        <Headline text={p.text} highlight={p.highlight} maxChars={11} width={1000} height={520} maxSize={220} align="center" />
      </div>
    </AbsoluteFill>
  );
};

export const ThumbnailWide: React.FC<ThumbProps> = (p) => {
  const i = pickScene(p.scene);
  // the 1080×1920 scene, scaled so the character and ghost (framed at 540,820) sit in the right half
  const s = p.bg ? p.bgZoomWide ?? 0.82 : 0.82;
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 960 - 540 * s, top: 380 - 820 * s, width: 1080, height: 1920, transform: `scale(${s})`, transformOrigin: "0 0", filter: "saturate(1.25) contrast(1.12) brightness(1.15)" }}>
        <Picture p={p} i={i} wide />
      </div>
      <Vignette strength={0.7} />
      <AbsoluteFill style={{ background: p.bg ? "linear-gradient(90deg, rgba(0,0,0,.96) 0%, rgba(0,0,0,.92) 44%, rgba(0,0,0,.4) 54%, transparent 64%)" : "linear-gradient(90deg, rgba(0,0,0,.92) 0%, rgba(0,0,0,.7) 38%, transparent 62%)" }} />
      <div style={{ position: "absolute", top: 34, left: 40 }}><Brand scale={0.72} /></div>
      <div style={{ position: "absolute", top: 150, left: 46, width: 660, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 18 }}>
        <Tag text={p.tag} scale={0.85} />
        <Headline text={p.text} highlight={p.highlight} maxChars={14} width={640} height={440} maxSize={150} align="left" />
      </div>
    </AbsoluteFill>
  );
};
