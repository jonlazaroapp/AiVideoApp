// Painted style: the same 6-scene plan, voice timing, captions and sound as StoryReel,
// but each scene is a painted picture (public/paint/<slug>/scene-N.png, made with mflux)
// with a slow camera move, light effects at the scene's event, and soft cross-fades.
import React from "react";
import { AbsoluteFill, Audio, Img, Sequence, interpolate, random, staticFile, useCurrentFrame, Easing } from "remotion";
import project from "../project.json";
import { plan, starts, REVEAL_AT, C, Captions, Grain, ChannelBug, EndCard, PlaceLabel, FPS } from "./StoryReel";

const slug = (project as { slug?: string }).slug ?? "";
const FADE = 12;
const ease = Easing.bezier(0.45, 0, 0.2, 1);
const lerp = (f: number, a: number, b: number, x: number, y: number) =>
  interpolate(f, [a, b], [x, y], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });

const PaintedScene: React.FC<{ i: number; d: number }> = ({ i, d }) => {
  const f = useCurrentFrame();
  const spec = plan.scenes[i];
  const R = Math.round(d * REVEAL_AT);
  const t = f / Math.max(1, d);
  // camera: a slow Ken Burns move chosen from the planned camera
  let zoom = 1.06, x = 0, y = 0;
  switch (spec?.camera) {
    case "slow_push": zoom = lerp(f, 0, d, 1.04, 1.2); break;
    case "close_on_character": zoom = lerp(f, 0, d, 1.18, 1.26); y = 40; break;
    case "dolly_out": zoom = lerp(f, 0, d, 1.25, 1.04); break;
    case "pan_to_entity": zoom = 1.16; x = lerp(f, R - 20, R + 30, 60, -60); break;
    case "tilt_up": zoom = 1.18; y = lerp(f, d * 0.15, d * 0.8, -110, 110); break;
    case "shake": zoom = lerp(f, 0, d, 1.1, 1.16); break;
    default: zoom = 1.04 + t * 0.07; x = (i % 2 ? -1 : 1) * t * 30;
  }
  let jx = 0, jy = 0;
  if (spec?.camera === "shake" && f > R) { jx = (random(`px${f}`) - 0.5) * 16; jy = (random(`py${f}`) - 0.5) * 16; }
  // light: flicker, blackout and flash at the scene's event
  let bright = 1, flash = 0;
  if (spec?.lighting === "flicker") bright = random(`pf${Math.floor(f / 3)}-${i}`) > 0.22 ? 1 : 0.45;
  if (spec?.lighting === "blackout") bright = f >= R - 6 ? 0.35 : 1;
  if (spec?.lighting === "blackout") flash = f >= R - 6 && f < R ? 0.6 : 0;
  if (spec?.entity?.reveal === "flash" && f >= R && f < R + 5) flash = Math.max(flash, 0.7 * (1 - (f - R) / 5));
  if (spec?.sfx === "thunder" && f >= R - 4 && f < R + 2) flash = Math.max(flash, 0.7);
  const fadeIn = i === 0 ? 1 : interpolate(f, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: fadeIn, overflow: "hidden", background: C.ink }}>
      <Img src={staticFile(`paint/${slug}/scene-${i}.png`)}
        style={{ position: "absolute", width: 1080, height: 1920, transform: `translate(${x + jx}px, ${y + jy}px) scale(${zoom})`, transformOrigin: "50% 45%", filter: `brightness(${bright}) saturate(1.05)` }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.35) 0%, transparent 22%, transparent 60%, rgba(0,0,0,.55) 100%)" }} />
      <AbsoluteFill style={{ background: "#fff", opacity: flash }} />
    </AbsoluteFill>
  );
};

export const PaintedReel: React.FC = () => {
  const scenes = plan.scenes.slice(0, 6);
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {scenes.map((_, i) => {
        // each scene starts FADE frames early (except the first) so it cross-fades over the previous one
        const from = Math.max(0, starts[i] - (i ? FADE : 0));
        const d = Math.max(1, starts[i + 1] - from);
        return (
          <Sequence key={i} from={from} durationInFrames={d}>
            <PaintedScene i={i} d={d} />
          </Sequence>
        );
      })}
      {scenes.map((spec, i) => {
        const text = (i === 0 ? [plan.location, plan.era].filter(Boolean).join(" · ") : spec.label || "").trim();
        const d = Math.max(1, starts[i + 1] - starts[i]);
        return text ? <Sequence key={`lb${i}`} from={starts[i]} durationInFrames={d}><PlaceLabel text={text} d={d} /></Sequence> : null;
      })}
      <Sequence from={starts[6]} durationInFrames={Math.round(5.5 * FPS)}><EndCard /></Sequence>
      <Grain />
      <ChannelBug />
      <Captions />
      <Audio src={staticFile("mix.wav")} />
    </AbsoluteFill>
  );
};
