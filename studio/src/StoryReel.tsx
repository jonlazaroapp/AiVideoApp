// Reusable story template: draws any story from a scene plan (src/data/plan.json)
// using a library of sets, toon characters, ghosts, camera moves and lighting.
// Timing comes from the voice-over (src/data/vo.json): 6 story scenes start at
// word 0 and the 5 anchors, then the end card plays after the voice ends.
import React from "react";
import { AbsoluteFill, Audio, Easing, Sequence, interpolate, random, staticFile, useCurrentFrame } from "remotion";
import vo from "./data/vo.json";
import planJson from "./data/plan.json";
import project from "../project.json";
import { Stickman, SuitStick, POSES, posed, walk, type Pose, type Expr } from "./stickman";
import { NEW_SETS, Prop, PROP_KINDS, PROP_X, ExtraGhost, EXTRA_GHOSTS, EXTRA_GHOST_HEIGHT } from "./places";

export const FPS = 30;

/* ---------- plan types (the scene planner in app/workflow.mjs fills these) ---------- */
export const SETS = ["bedroom", "living_room", "sari_sari_store", "office", "hallway", "kitchen", "bathroom", "street_night", "forest_road",
  "ancestral_house", "stone_dungeon", "fort_grounds", "construction_site", "abandoned_building", "church", "hospital_ward", "classroom", "cemetery", "bahay_kubo"] as const;
export const LOOKS = ["kid", "woman", "lola", "man"] as const;
export const ACTIONS = ["stand", "sit", "doze", "walk_in", "walk_away", "run_away", "turn_around", "scared", "freeze", "look_up", "peer", "reach", "sit_scared"] as const;
export const EXPRS = ["neutral", "bored", "worried", "scared", "shocked", "sleepy"] as const;
export const ENTITIES = ["none", "tall_shadow", "white_lady", "headless_suit", "child_ghost", "glowing_eyes", "hands_from_above", ...EXTRA_GHOSTS] as const;
export const PLACES = ["doorway", "window", "mirror", "ceiling", "corner", "behind_character", "far", "on_prop"] as const;
export const REVEALS = ["fade_in", "flash", "walk_past", "peek", "vanish"] as const;
export const CAMERAS = ["wide", "slow_push", "close_on_character", "pan_to_entity", "tilt_up", "shake", "dolly_out"] as const;
export const LIGHTS = ["bulb", "flicker", "dark", "tv_glow", "moonlight", "daylight", "blackout", "flashlight"] as const;
export const SFX = ["none", "footsteps", "knock", "door_creak", "whisper", "sting", "static", "thunder", "phone_buzz", "heartbeat"] as const;

type SetId = (typeof SETS)[number];
type CharSpec = { look: (typeof LOOKS)[number]; position: "left" | "center" | "right"; action: (typeof ACTIONS)[number]; expr: Expr; exprLater: Expr; facing: "left" | "right" };
type EntitySpec = { kind: (typeof ENTITIES)[number]; place: (typeof PLACES)[number]; reveal: (typeof REVEALS)[number] };
type PropSpec = { kind: (typeof PROP_KINDS)[number]; position: "left" | "center" | "right" | "back_left" | "back_right" };
export type SceneSpec = { name: string; set: SetId; time: "night" | "day"; lighting: (typeof LIGHTS)[number]; camera: (typeof CAMERAS)[number]; characters: CharSpec[]; entity: EntitySpec; sfx: (typeof SFX)[number]; props?: PropSpec[]; label?: string };
export type Plan = { scenes: SceneSpec[]; location?: string; era?: string };

export const plan = planJson as unknown as Plan;

/* ---------- timing ---------- */
type Word = { w: string; start: number; end: number };
const words = vo.words as Word[];
const anchors = (vo as { anchors?: number[] }).anchors ?? [];
const voEnd = words.length ? words[words.length - 1].end : 10;
const sec = (s: number) => Math.round(s * FPS);
export const starts = anchors.length === 5 && words.length
  ? [0, ...anchors.map((i) => sec(Math.max(0, words[i].start - 0.25))), sec(voEnd + 0.8)]
  : [0, 1, 2, 3, 4, 5, 6].map((k) => sec((voEnd / 6) * k + (k === 6 ? 0.8 : 0)));
const OUTRO = sec(5.5);
export const storyFrames = starts[6] + OUTRO;
export const REVEAL_AT = 0.4; // share of each scene before the ghost/event happens (build_audio_story.py uses the same)

/* ---------- helpers ---------- */
export const C = { ink: "#07080b", mint: "#7dffc4", bulb: "#f6c76b", crt: "#9fd8ff", moon: "#cfe0ff" };
const ease = Easing.bezier(0.45, 0, 0.2, 1);
const lerp = (f: number, a: number, b: number, from: number, to: number, e = ease) =>
  interpolate(f, [a, b], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const mixPt = (t: number, a: number[], b: number[]) => a.map((v, i) => v + (b[i] - v) * t);
const FLOOR = 1820;
type Rect = { x: number; y: number; w: number; h: number };

/* ---------- sets ---------- */
type SetDef = {
  wall: [string, string]; floor: [string, string]; // [night, day]
  door: Rect; window?: Rect; mirror?: Rect; far?: [number, number, number]; // far = x, floorY, scale
  outdoor?: boolean; tv?: [number, number]; customDoor?: boolean; customWindow?: boolean;
  draw: (night: boolean, f: number) => React.ReactNode;
  front?: (night: boolean, f: number) => React.ReactNode;
};

const Sky: React.FC<{ night: boolean; r: Rect }> = ({ night, r }) => (
  <g>
    <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={night ? "#0d1830" : "#9fc3e0"} />
    {night && <circle className="noink" cx={r.x + r.w * 0.7} cy={r.y + r.h * 0.3} r={Math.min(r.w, r.h) * 0.12} fill={C.moon} opacity={0.9} />}
  </g>
);
const WindowFrame: React.FC<{ r: Rect; night: boolean; inner?: React.ReactNode }> = ({ r, night, inner }) => (
  <g>
    <rect x={r.x - 14} y={r.y - 14} width={r.w + 28} height={r.h + 28} fill="#3b2f25" />
    <Sky night={night} r={r} />
    {inner}
    <rect x={r.x + r.w / 2 - 6} y={r.y} width={12} height={r.h} fill="#3b2f25" />
    <rect x={r.x} y={r.y + r.h / 2 - 6} width={r.w} height={12} fill="#3b2f25" />
  </g>
);
const Doorway: React.FC<{ r: Rect; night: boolean; color?: string }> = ({ r, night, color = "#3b2a1c" }) => (
  <g>
    <rect x={r.x - 16} y={r.y - 16} width={r.w + 32} height={r.h + 16} fill={color} />
    <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={night ? "#030304" : "#2a2620"} />
  </g>
);
const CRT: React.FC<{ x: number; y: number; on: boolean; f: number }> = ({ x, y, on, f }) => (
  <g transform={`translate(${x},${y})`}>
    <rect width={260} height={210} rx={18} fill="#2a2a2c" />
    <rect x={24} y={22} width={212} height={150} rx={18} fill={on ? C.crt : "#0a0c0d"} opacity={on ? 0.75 + random(`crt${f}`) * 0.2 : 1} />
    <circle cx={226} cy={190} r={7} fill={on ? "#e44" : "#411"} />
  </g>
);
const Bulb: React.FC<{ x: number; y: number; on: number }> = ({ x, y, on }) => (
  <g>
    <line x1={x} y1={y - 400} x2={x} y2={y - 10} stroke="#222" strokeWidth={4} />
    <path d={`M${x - 50} ${y + 8} Q${x} ${y - 60} ${x + 50} ${y + 8} Z`} fill="#2d3d6b" />
    <circle cx={x} cy={y + 10} r={16} fill={C.bulb} opacity={0.3 + on * 0.7} />
  </g>
);
const Tube: React.FC<{ x: number; y: number; w: number }> = ({ x, y, w }) => (
  <g><rect x={x} y={y} width={w} height={22} rx={8} fill="#dfe9e6" /><rect x={x - 6} y={y - 10} width={w + 12} height={12} fill="#555" /></g>
);
const Tree: React.FC<{ x: number; s: number; night: boolean }> = ({ x, s, night }) => (
  <g transform={`translate(${x},${FLOOR}) scale(${s})`}>
    <rect x={-28} y={-900} width={56} height={900} fill={night ? "#15120e" : "#4a3a2a"} />
    <path d="M0 -1400 L-260 -800 L-120 -820 L-300 -500 L300 -500 L120 -820 L260 -800 Z" fill={night ? "#0f1a14" : "#2f5a3a"} />
  </g>
);

const OLD_SETS: Record<string, SetDef> = {
  bedroom: {
    wall: ["#1c1a26", "#a99d8a"], floor: ["#120f0c", "#6b5644"],
    door: { x: 90, y: 900, w: 240, h: 920 }, window: { x: 620, y: 700, w: 320, h: 380 },
    draw: (n) => (
      <g>
        <rect x={560} y={1500} width={520} height={60} rx={10} fill={n ? "#3b2a1c" : "#7a5a3c"} />
        <rect x={1020} y={1260} width={60} height={560} rx={8} fill={n ? "#3b2a1c" : "#7a5a3c"} />
        <rect x={580} y={1440} width={460} height={80} rx={30} fill={n ? "#4a5a7a" : "#8fa5c8"} />
        <rect x={960} y={1390} width={90} height={60} rx={22} fill="#e8e4da" />
        <rect x={580} y={1560} width={20} height={260} fill="#2a1f15" />
        <rect x={420} y={1580} width={120} height={240} fill={n ? "#33261a" : "#6f5236"} />
        <rect x={455} y={1490} width={50} height={90} rx={10} fill="#d8c48a" />
      </g>
    ),
  },
  living_room: {
    wall: ["#1f1a14", "#b5a688"], floor: ["#110e0b", "#6e5a45"],
    door: { x: 90, y: 900, w: 240, h: 920 }, window: { x: 420, y: 720, w: 280, h: 340 }, tv: [900, 1380],
    draw: (n, f) => (
      <g>
        <rect x={760} y={1560} width={300} height={260} fill={n ? "#3b2a1c" : "#6b4c32"} />
        <CRT x={780} y={1350} on={n} f={f} />
        <rect x={360} y={1600} width={360} height={140} rx={30} fill={n ? "#5a2f2f" : "#a3504a"} />
        <rect x={340} y={1540} width={60} height={200} rx={24} fill={n ? "#4a2626" : "#8e4440"} />
        <rect x={680} y={1540} width={60} height={200} rx={24} fill={n ? "#4a2626" : "#8e4440"} />
      </g>
    ),
  },
  sari_sari_store: {
    wall: ["#1a1712", "#a89a80"], floor: ["#0d0b09", "#5a4a3a"],
    door: { x: 90, y: 900, w: 240, h: 920 }, tv: [860, 1150],
    draw: (n, f) => (
      <g>
        {[760, 940, 1120].map((sy, r) => (
          <g key={sy}>
            <rect x={430} y={sy} width={600} height={16} fill="#3b2a1c" />
            {[0, 1, 2, 3, 4].map((j) => (
              <g key={j} transform={`translate(${470 + j * 112},${sy - 92})`}>
                <rect width={80} height={92} rx={14} fill="#c8d6d0" opacity={0.3} />
                <rect x={10} y={40} width={60} height={46} rx={8} fill={["#d6544a", "#e7b44a", "#5aa27a", "#c46fb0", "#e98a3d"][(j + r) % 5]} opacity={0.7} />
              </g>
            ))}
          </g>
        ))}
        <rect x={680} y={1460} width={360} height={360} rx={14} fill={n ? "#4a4840" : "#9a978c"} />
        <CRT x={730} y={1250} on={n} f={f} />
      </g>
    ),
  },
  office: {
    wall: ["#151a1f", "#9ea7ad"], floor: ["#0c0f12", "#55606a"],
    door: { x: 90, y: 1000, w: 240, h: 820 }, window: { x: 420, y: 660, w: 620, h: 420 },
    draw: (n) => (
      <g>
        <Tube x={160} y={540} w={300} /><Tube x={640} y={540} w={300} />
        <rect x={420} y={1500} width={620} height={30} fill={n ? "#3a3f45" : "#8a9299"} />
        <rect x={450} y={1530} width={20} height={290} fill="#222" /><rect x={990} y={1530} width={20} height={290} fill="#222" />
        <rect x={520} y={1330} width={190} height={150} rx={10} fill="#1b1e22" />
        <rect x={535} y={1345} width={160} height={110} rx={6} fill={n ? "#6fa8c8" : "#3a4d5a"} opacity={0.8} />
        <rect x={600} y={1480} width={30} height={22} fill="#1b1e22" />
        <rect x={800} y={1330} width={190} height={150} rx={10} fill="#1b1e22" />
        <rect x={815} y={1345} width={160} height={110} rx={6} fill="#20262c" />
        <rect x={60} y={970} width={300} height={30} fill="#888d91" />
      </g>
    ),
  },
  hallway: {
    wall: ["#1a1a1c", "#a7a39a"], floor: ["#0e0e0f", "#5d5a54"],
    door: { x: 440, y: 980, w: 200, h: 420 }, far: [540, 1400, 0.42],
    draw: (n) => (
      <g>
        <path d="M-400 480 L440 980 L440 1400 L-400 2300 Z" fill={n ? "#141416" : "#8f8b82"} />
        <path d="M1480 480 L640 980 L640 1400 L1480 2300 Z" fill={n ? "#141416" : "#8f8b82"} />
        <path d="M-400 2300 L440 1400 L640 1400 L1480 2300 Z" fill={n ? "#0b0b0c" : "#4e4b45"} />
        <path d="M140 1060 L300 1150 L300 1560 L140 1700 Z" fill="#2c2219" />
        <path d="M940 1060 L780 1150 L780 1560 L940 1700 Z" fill="#2c2219" />
        <Tube x={470} y={900} w={140} /><Tube x={420} y={760} w={240} />
      </g>
    ),
  },
  kitchen: {
    wall: ["#1b1d18", "#b3b09a"], floor: ["#0f100d", "#6a6a58"],
    door: { x: 90, y: 900, w: 240, h: 920 }, window: { x: 440, y: 760, w: 300, h: 360 },
    draw: (n) => (
      <g>
        <rect x={380} y={1500} width={420} height={320} fill={n ? "#3a3a34" : "#8c8a78"} />
        <rect x={370} y={1480} width={440} height={30} fill={n ? "#55554c" : "#b8b5a0"} />
        <rect x={520} y={1440} width={8} height={50} fill="#777" /><path d="M520 1440 q30 -20 50 0" stroke="#777" strokeWidth={8} fill="none" />
        <rect x={840} y={1180} width={220} height={640} rx={20} fill={n ? "#c9ccc6" : "#eef0ea"} />
        <rect x={870} y={1350} width={12} height={110} rx={6} fill="#777" />
        <rect x={840} y={1320} width={220} height={8} fill="#999" />
      </g>
    ),
  },
  bathroom: {
    wall: ["#18201f", "#a9bdb8"], floor: ["#0d1110", "#5f6e6a"],
    door: { x: 90, y: 900, w: 240, h: 920 }, mirror: { x: 460, y: 800, w: 300, h: 380 }, window: { x: 860, y: 640, w: 150, h: 130 },
    draw: (n) => (
      <g>
        {Array.from({ length: 8 }).map((_, i) => <line key={i} x1={360} y1={1230 + i * 75} x2={1080} y2={1230 + i * 75} stroke="#000" strokeOpacity={0.25} strokeWidth={3} />)}
        <rect x={446} y={786} width={328} height={408} rx={12} fill="#9aa39f" />
        <rect x={470} y={1440} width={280} height={60} rx={20} fill={n ? "#cfd6d3" : "#f1f4f2"} />
        <rect x={580} y={1500} width={60} height={320} fill={n ? "#bfc6c3" : "#e3e7e5"} />
        <rect x={600} y={1400} width={20} height={44} fill="#888" />
      </g>
    ),
  },
  street_night: {
    wall: ["#0d1830", "#9fc3e0"], floor: ["#121214", "#55555a"], outdoor: true,
    door: { x: 160, y: 1260, w: 150, h: 260 }, window: { x: 620, y: 1180, w: 130, h: 120 }, far: [540, 1560, 0.4],
    draw: (n) => (
      <g>
        {n && <circle className="noink" cx={860} cy={700} r={60} fill={C.moon} opacity={0.9} />}
        <path d="M60 1520 L60 1080 L240 940 L420 1080 L420 1520 Z" fill={n ? "#1c1a1f" : "#8a6f5a"} />
        <path d="M480 1520 L480 1060 L700 900 L920 1060 L920 1520 Z" fill={n ? "#191820" : "#7a6a5f"} />
        <rect x={160} y={1260} width={150} height={260} fill={n ? "#060507" : "#3a2a1c"} />
        <rect x={620} y={1180} width={130} height={120} fill={n ? "#060507" : "#2a3440"} />
        <rect x={150} y={1180} width={100} height={60} fill={n ? "#f6c76b" : "#9fc3e0"} opacity={n ? 0.35 : 1} />
        <rect x={980} y={1000} width={20} height={820} fill="#2a2a2e" />
        <rect x={940} y={990} width={100} height={22} rx={8} fill="#3a3a40" />
        <rect x={-400} y={1520} width={1880} height={30} fill="#2b2b30" />
      </g>
    ),
  },
  forest_road: {
    wall: ["#0b1322", "#a9c6d8"], floor: ["#0c0e0b", "#4f5a3a"], outdoor: true,
    door: { x: 440, y: 1100, w: 200, h: 720 }, far: [540, 1500, 0.4],
    draw: (n) => (
      <g>
        {n && <circle className="noink" cx={760} cy={640} r={70} fill={C.moon} opacity={0.85} />}
        <path d="M380 1820 L520 1480 L560 1480 L700 1820 Z" fill={n ? "#24211b" : "#8a7a5a"} />
        <Tree x={120} s={1.05} night={n} /><Tree x={330} s={0.8} night={n} /><Tree x={-60} s={1.2} night={n} />
        <Tree x={760} s={0.85} night={n} /><Tree x={980} s={1.15} night={n} /><Tree x={1160} s={0.9} night={n} />
      </g>
    ),
  },
};
const SETDEFS = { ...OLD_SETS, ...(NEW_SETS as Record<string, SetDef>) } as Record<SetId, SetDef>;

const SetView: React.FC<{ set: SetDef; night: boolean; f: number }> = ({ set, night, f }) => {
  const i = night ? 0 : 1;
  return (
    <g className="ink">
      <rect className="noink" x={-400} y={-400} width={1880} height={2800} fill={set.wall[i]} />
      {!set.outdoor && <rect x={-400} y={440} width={1880} height={90} fill={night ? "#2a2018" : "#6b5a45"} />}
      {set.outdoor && night && Array.from({ length: 30 }).map((_, k) => <circle key={k} className="noink" cx={random(`st${k}`) * 1400 - 160} cy={random(`sy${k}`) * 700 + 300} r={2 + random(`sr${k}`) * 2} fill="#fff" opacity={0.5} />)}
      <rect x={-400} y={FLOOR} width={1880} height={900} fill={set.floor[i]} />
      {!set.outdoor && !set.customDoor && <Doorway r={set.door} night={night} />}
      {set.window && !set.outdoor && !set.customWindow && <WindowFrame r={set.window} night={night} />}
      {set.draw(night, f)}
    </g>
  );
};

/* ---------- ghosts ---------- */
const Ghost: React.FC<{ kind: EntitySpec["kind"]; x: number; y: number; s: number; f: number; walking?: boolean; opacity?: number }> = ({ kind, x, y, s, f, walking, opacity = 1 }) => {
  const sway = Math.sin(f / 20) * 6;
  switch (kind) {
    case "tall_shadow":
      return (
        <g transform={`translate(${x},${y}) scale(${s})`} opacity={opacity}>
          <path className="noink" d={`M-70 -880 Q0 -960 70 -880 L90 -640 L150 -560 L170 0 L-170 0 L-150 -560 L-90 -640 Z`} fill="#000" stroke="#4a5878" strokeWidth={7} strokeOpacity={0.8} />
          <circle cx={-26 + sway * 0.2} cy={-820} r={9} fill="#f3e9d2" /><circle cx={26 + sway * 0.2} cy={-820} r={9} fill="#f3e9d2" />
        </g>
      );
    case "white_lady":
      return (
        <g transform={`translate(${x + sway},${y}) scale(${s})`} opacity={opacity}>
          <path d="M-60 -700 L60 -700 L170 0 L-170 0 Z" fill="#e9e6df" opacity={0.92} />
          <path d="M-58 -560 L-120 -280 L-100 -276 L-44 -520 Z M58 -560 L120 -280 L100 -276 L44 -520 Z" fill="#d8d3c8" />
          <ellipse cx={0} cy={-760} rx={62} ry={72} fill="#ddd8cc" />
          <path d="M-70 -800 Q0 -880 70 -800 L84 -420 L40 -470 L0 -400 L-40 -470 L-84 -420 Z" fill="#0b0a0b" />
        </g>
      );
    case "headless_suit":
      return <SuitStick x={x} y={y - 940 * s} scale={s} walking={walking} phase={f * 0.45} opacity={opacity} />;
    case "child_ghost":
      return (
        <g transform={`translate(${x},${y + Math.sin(f / 9) * 6}) scale(${s})`} opacity={opacity * 0.9}>
          <path d="M-60 -300 L60 -300 L80 -10 L-80 -10 Z" fill="#cfd3d6" />
          <circle cx={0} cy={-370} r={70} fill="#e6e8ea" />
          <ellipse cx={-24} cy={-372} rx={13} ry={18} fill="#050506" /><ellipse cx={24} cy={-372} rx={13} ry={18} fill="#050506" />
          <path d="M-14 -330 Q0 -322 14 -330" stroke="#050506" strokeWidth={5} fill="none" />
        </g>
      );
    case "glowing_eyes": {
      const blink = (f % 70) < 4 ? 0.15 : 1;
      return (
        <g transform={`translate(${x},${y}) scale(${s})`} opacity={opacity} className="noink">
          <ellipse cx={-34} cy={0} rx={16} ry={10 * blink} fill="#ff3b30" /><ellipse cx={34} cy={0} rx={16} ry={10 * blink} fill="#ff3b30" />
          <ellipse cx={0} cy={0} rx={90} ry={50} fill="#ff3b30" opacity={0.08} />
        </g>
      );
    }
    case "hands_from_above": {
      const shake = Math.sin(f * 0.9) * 1.5;
      return (
        <g transform={`translate(${x + shake},${y}) scale(${s})`} opacity={opacity}>
          {[-1, 1].map((side) => (
            <g key={side} transform={`translate(${side * 110},0) rotate(${side * -8})`}>
              <rect x={-22} y={-700} width={44} height={720} rx={18} fill="#d9d2c2" />
              <ellipse cx={0} cy={30} rx={40} ry={34} fill="#e8e2d4" />
              {[0, 1, 2, 3].map((i) => <rect key={i} x={-36 + i * 19} y={36} width={15} height={90 + (i % 3 === 0 ? 0 : 26)} rx={7} fill="#e8e2d4" />)}
            </g>
          ))}
        </g>
      );
    }
    default:
      return <ExtraGhost kind={kind} x={x} y={y} s={s} f={f} opacity={opacity} />;
  }
};

/* ---------- characters ---------- */
const POSX = { left: 300, center: 540, right: 790 };
const scaleOf = (look: CharSpec["look"]) => (look === "kid" ? 1.15 : 1.3);
const SITY = 1650;
const blinkAt = (f: number, seed = 0) => (f + seed * 37) % 97 < 4;

const Chair: React.FC<{ x: number }> = ({ x }) => (
  <g>
    <rect x={x - 70} y={SITY} width={140} height={22} rx={8} fill="#7a3b2c" />
    <path d={`M${x - 58} ${SITY + 22} L${x - 70} ${FLOOR} M${x + 58} ${SITY + 22} L${x + 70} ${FLOOR}`} stroke="#5d2c20" strokeWidth={12} strokeLinecap="round" />
  </g>
);

type CharState = { x: number; y: number; pose: Pose; facing: 1 | -1; expr: Expr; sit: boolean; s: number };
function charState(c: CharSpec, f: number, d: number, k: number): CharState {
  const s = scaleOf(c.look);
  const R = Math.round(d * REVEAL_AT);
  const face: 1 | -1 = c.facing === "left" ? -1 : 1;
  const x0 = POSX[c.position] ?? 540;
  const stand = FLOOR - 140 * s;
  const expr: Expr = f < R ? c.expr : c.exprLater;
  const breathe: Pose = { ...POSES.stand, lean: Math.sin((f + k * 20) / 25) * 2 };
  const tremble = Math.sin(f * 1.7) * 2;
  switch (c.action) {
    case "sit": return { x: x0, y: SITY, pose: { ...POSES.sit, lean: 6 + Math.sin(f / 25) * 2 }, facing: face, expr, sit: true, s };
    case "doze": { const nod = Math.sin(f / 22); return { x: x0, y: SITY, pose: { ...POSES.doze, head: 22 + nod * 12 }, facing: face, expr: f < R ? "sleepy" : c.exprLater, sit: true, s }; }
    case "sit_scared": return { x: x0 + (f > R ? tremble : 0), y: SITY, pose: posed(f, [[0, POSES.sit], [R, POSES.sit], [R + 8, POSES.sitFlinch]]), facing: face, expr, sit: true, s };
    case "walk_in": {
      const arrive = Math.min(sec(1.8), Math.round(d * 0.35));
      const from = face === 1 ? -260 : 1340;
      const x = lerp(f, 0, arrive, from, x0, Easing.linear);
      return { x, y: stand, pose: f < arrive ? walk(f * 0.35, 0.8) : breathe, facing: face, expr, sit: false, s };
    }
    case "walk_away": case "run_away": {
      const go = R + (c.action === "run_away" ? 4 : 10);
      const dir: 1 | -1 = x0 >= 540 ? 1 : -1;
      const speed = c.action === "run_away" ? sec(1.1) : sec(2.4);
      const x = lerp(f, go, go + speed, x0, dir === 1 ? 1400 : -320, Easing.in(Easing.quad));
      return { x, y: stand, pose: f < go ? breathe : walk(f * (c.action === "run_away" ? 0.7 : 0.35), c.action === "run_away" ? 1.3 : 0.8), facing: f < go ? face : dir, expr, sit: false, s };
    }
    case "turn_around": return { x: x0, y: stand, pose: f < R ? breathe : posed(f, [[R, POSES.stand], [R + 10, POSES.freeze]]), facing: f < R ? face : ((-face) as 1 | -1), expr, sit: false, s };
    case "scared": return { x: x0 + (f > R ? tremble : 0), y: stand, pose: posed(f, [[0, breathe], [R, breathe], [R + 8, POSES.scared]]), facing: face, expr, sit: false, s };
    case "freeze": return { x: x0, y: stand, pose: posed(f, [[0, breathe], [R, breathe], [R + 6, POSES.freeze]]), facing: face, expr, sit: false, s };
    case "look_up": return { x: x0, y: stand, pose: posed(f, [[0, breathe], [Math.round(d * 0.25), breathe], [Math.round(d * 0.25) + 14, { ...POSES.stand, head: -30, lean: -6 }]]), facing: face, expr, sit: false, s };
    case "peer": return { x: x0, y: stand, pose: { ...POSES.peer, lean: 24 + Math.sin(f / 18) * 3 }, facing: face, expr, sit: false, s };
    case "reach": return { x: x0, y: stand, pose: posed(f, [[0, breathe], [R - 10, POSES.reach], [R + 4, POSES.reach], [R + 14, POSES.freeze]]), facing: face, expr, sit: false, s };
    default: return { x: x0, y: stand, pose: breathe, facing: face, expr, sit: false, s };
  }
}

/* ---------- one scene ---------- */
const placeRect = (set: SetDef, place: EntitySpec["place"]): { clip?: Rect; x: number; floor: number; s: number; top?: number } => {
  const fromRect = (r: Rect) => ({ clip: r, x: r.x + r.w / 2, floor: r.y + r.h, s: Math.min(1, (r.h * 0.95) / 900) });
  switch (place) {
    case "doorway": return fromRect(set.door);
    case "window": return set.window ? fromRect(set.window) : fromRect(set.door);
    case "mirror": return set.mirror ? fromRect(set.mirror) : set.window ? fromRect(set.window) : fromRect(set.door);
    case "ceiling": return { x: 540, floor: 560, s: 1, top: 540 };
    case "corner": return { x: 1000, floor: FLOOR, s: 0.95 };
    case "far": return set.far ? { x: set.far[0], floor: set.far[1], s: set.far[2] } : fromRect(set.door);
    case "on_prop": return { x: 860, floor: FLOOR, s: 0.95 };
    default: return { x: 820, floor: FLOOR, s: 1.0 };
  }
};

export const Scene: React.FC<{ spec: SceneSpec; d: number; idx: number; still?: boolean }> = ({ spec, d, idx, still }) => {
  const f = useCurrentFrame();
  const set = SETDEFS[spec.set] ?? SETDEFS.living_room;
  const night = spec.time !== "day" && spec.lighting !== "daylight";
  const R = Math.round(d * REVEAL_AT);

  // characters
  const chars = (spec.characters || []).slice(0, 2).map((c, k) => ({ c, st: charState(c, f, d, k) }));
  const main = chars[0]?.st;
  const headOf = (st?: CharState) => st ? [st.x, st.y - 170 * st.s] : [540, 1400];

  // entity
  const e = spec.entity?.kind && spec.entity.kind !== "none" ? spec.entity : null;
  let place = e ? placeRect(set, e.place) : null;
  if (e && place && e.place === "behind_character" && main) place = { x: main.x + (main.x > 540 ? -230 : 230), floor: FLOOR, s: 1.05 };
  const props = (spec.props || []).slice(0, 3).map((p) => ({ ...p, x: PROP_X[p.position] ?? 540, s: p.position.startsWith("back") ? 0.72 : 1 }));
  if (e && e.place === "on_prop") place = props[0] ? { x: props[0].x, floor: FLOOR - 40 * props[0].s, s: 0.95 * props[0].s } : placeRect(set, "corner");
  if (e && place && e.kind === "hands_from_above" && !place.clip) place = { x: main ? main.x : 540, floor: main ? main.y - 330 * main.s - 170 : 900, s: 1 };
  let eOpacity = 0, eX = place?.x ?? 0;
  if (e && place) {
    const fadeLen = sec(0.8);
    if (e.reveal === "fade_in") eOpacity = lerp(f, R, R + fadeLen, 0, 1);
    else if (e.reveal === "flash") eOpacity = f >= R ? 1 : 0;
    else if (e.reveal === "vanish") eOpacity = f < R ? 0.9 : f < R + 6 ? (f % 2 ? 0.9 : 0) : 0;
    else if (e.reveal === "walk_past") {
      const w = place.clip ? place.clip.w : 900;
      const a = R - sec(0.5), b = R + sec(1.6);
      eX = lerp(f, a, b, place.x - w * 0.9, place.x + w * 0.9, Easing.linear);
      eOpacity = f > a && f < b ? 1 : 0;
    } else if (e.reveal === "peek" && e.kind === "hands_from_above") {
      eOpacity = f >= R ? 1 : 0;
    } else if (e.reveal === "peek") {
      const w = place.clip ? place.clip.w : 300;
      eX = lerp(f, R, R + sec(1.2), place.x + w * 0.75, place.x + w * 0.2);
      eOpacity = f >= R ? 1 : 0;
    }
  }
  const entityPt = place && e ? [eX, e.kind === "glowing_eyes" ? place.floor - 520 * place.s : e.kind === "hands_from_above" ? place.floor + 40 : place.floor - 700 * place.s] : headOf(main);

  // camera
  const base = [540, 1500, 540, 980];
  const mh = headOf(main);
  let zoom = 0.97, focus = base;
  const t = f / Math.max(1, d);
  switch (spec.camera) {
    case "slow_push": zoom = lerp(f, 0, d, 1.0, 1.3); focus = mixPt(t, base, [mh[0], mh[1] + 120, 540, 860]); break;
    case "close_on_character": zoom = 1.65; focus = [mh[0], mh[1], 540, 800]; break;
    case "pan_to_entity": { const p = lerp(f, R - sec(0.6), R + sec(0.6), 0, 1); zoom = 1.15; focus = mixPt(p, [mh[0], mh[1] + 100, 540, 860], [entityPt[0], entityPt[1] + 120, 540, 760]); break; }
    case "tilt_up": { const p = lerp(f, d * 0.2, d * 0.7, 0, 1); zoom = 1.1; focus = mixPt(p, [mh[0], mh[1] + 100, 540, 880], [mh[0], mh[1] - 260, 540, 640]); break; }
    case "dolly_out": zoom = lerp(f, 0, d, 1.6, 1.0); focus = mixPt(t, [mh[0], mh[1], 540, 820], base); break;
    default: zoom = lerp(f, 0, d, 0.97, 1.05);
  }
  if (still) {
    // thumbnail framing: character and ghost together in the upper-middle of the frame
    const H: Record<string, number> = { white_lady: 880, tall_shadow: 960, headless_suit: 960, child_ghost: 440, ...EXTRA_GHOST_HEIGHT };
    if (e && place && H[e.kind]) {
      // fit the whole ghost (top at y≈439, under the badge) and the character's head (above y≈950, over the caption)
      const top = place.floor - H[e.kind] * place.s - 30;
      const span = Math.max(1, Math.max(mh[1], place.floor - 200 * place.s) - top);
      zoom = Math.max(0.68, Math.min(1.12, 511 / span, 720 / Math.max(1, Math.abs(mh[0] - eX))));
      focus = [(mh[0] + eX) / 2, top, 540, 439];
    } else {
      const tgt = e && place ? [(mh[0] + entityPt[0]) / 2, Math.min(mh[1], entityPt[1] + 150)] : mh;
      zoom = 1.12; focus = [tgt[0], tgt[1] + 120, 540, 820];
    }
  }
  let jx = 0, jy = 0;
  if (spec.camera === "shake" && f > R && !still) { jx = (random(`jx${f}`) - 0.5) * 18; jy = (random(`jy${f}`) - 0.5) * 18; }

  // lighting
  let dark = night ? 0.18 : 0, bulbOn = night ? 1 : 0, flash = 0;
  if (spec.lighting === "flicker") { bulbOn = random(`fk${Math.floor(f / 3)}-${idx}`) > 0.25 ? 1 : 0.2; dark = 0.22 + (1 - bulbOn) * 0.3; }
  if (spec.lighting === "dark") dark = 0.5;
  if (spec.lighting === "moonlight") dark = 0.35;
  if (spec.lighting === "tv_glow") dark = 0.38;
  const torch = spec.lighting === "flashlight" && !still;
  if (torch) dark = 0.8;
  if (spec.lighting === "blackout") { const off = f >= R - 6; bulbOn = off ? 0 : 1; dark = off ? 0.62 : 0.18; flash = lerp(f, R - 6, R - 2, 1, 0) * (f >= R - 6 ? 1 : 0); }
  if (e?.reveal === "flash") flash = Math.max(flash, f >= R && f < R + 5 ? 1 - (f - R) / 5 : 0);
  if (spec.sfx === "thunder") flash = Math.max(flash, f >= R - 4 && f < R + 2 ? 0.8 : 0);
  if (still) { dark = Math.min(dark, night ? 0.16 : 0); flash = 0; if (!set.outdoor && night) bulbOn = 1; }
  const showBulb = !set.outdoor && night && ["bulb", "flicker", "blackout"].includes(spec.lighting);
  const fadeIn = still ? 1 : interpolate(f, [0, 8], [0, 1], { extrapolateRight: "clamp" });

  const clipId = `pl${idx}`;
  const handDrop = e?.kind === "hands_from_above" && !place?.clip ? lerp(f, R, R + sec(1.2), -420, 0, Easing.out(Easing.cubic)) : 0;
  const ghost = e && place ? (
    <Ghost kind={e.kind} x={eX} y={handDrop + (e.kind === "glowing_eyes" ? (place.clip ? place.clip.y + place.clip.h * 0.45 : place.floor - 520 * place.s) : place.floor)} s={e.kind === "hands_from_above" ? 1 : e.kind === "glowing_eyes" ? Math.max(place.s, 0.7) : place.s} f={f} walking={e.reveal === "walk_past"} opacity={eOpacity} />
  ) : null;

  return (
    <AbsoluteFill style={{ opacity: fadeIn }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute" }}>
        <defs>
          <radialGradient id={`glow${idx}`}><stop offset="0" stopColor={C.bulb} stopOpacity={0.6} /><stop offset="1" stopColor={C.bulb} stopOpacity={0} /></radialGradient>
          <radialGradient id={`tv${idx}`}><stop offset="0" stopColor={C.crt} stopOpacity={0.5} /><stop offset="1" stopColor={C.crt} stopOpacity={0} /></radialGradient>
          <linearGradient id={`cone${idx}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.bulb} stopOpacity={0.45} /><stop offset="1" stopColor={C.bulb} stopOpacity={0} /></linearGradient>
          <filter id={`soft${idx}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={40} /></filter>
          {place?.clip && <clipPath id={clipId}><rect x={place.clip.x} y={place.clip.y} width={place.clip.w} height={place.clip.h} /></clipPath>}
        </defs>
        <style>{`.ink :is(rect,path,ellipse,circle):not(.noink):not(.noink *){stroke:#0e0e10;stroke-width:5px;stroke-linejoin:round}`}</style>
        <rect width={1080} height={1920} fill={C.ink} />
        <g transform={`translate(${focus[2] + jx},${focus[3] + jy}) scale(${zoom}) translate(${-focus[0]},${-focus[1]})`}>
          <SetView set={set} night={night} f={f} />
          {/* ghosts seen through doorways, windows and mirrors sit inside the opening */}
          {ghost && place?.clip && <g clipPath={`url(#${clipId})`} className="ink">{ghost}</g>}
          {set.front && <g className="ink">{set.front(night, f)}</g>}
          {props.map((p, k) => <g key={`pr${k}`} className="ink"><Prop kind={p.kind} x={p.x} s={p.s} night={night} f={f} seed={idx * 10 + k} /></g>)}
          {showBulb && (
            <g>
              <Bulb x={540} y={620} on={bulbOn} />
              <circle className="noink" cx={540} cy={630} r={300} fill={`url(#glow${idx})`} opacity={0.6 * bulbOn} />
              <path className="noink" d={`M505 640 L120 ${FLOOR} L960 ${FLOOR} L575 640 Z`} fill={`url(#cone${idx})`} opacity={0.5 * bulbOn} />
            </g>
          )}
          {set.tv && spec.lighting === "tv_glow" && <ellipse className="noink" cx={set.tv[0]} cy={set.tv[1]} rx={600} ry={500} fill={`url(#tv${idx})`} opacity={0.7 + random(`tg${f}`) * 0.2} />}
          {ghost && !place?.clip && e?.place !== "behind_character" && <g className="ink">{ghost}</g>}
          {ghost && e?.place === "behind_character" && <g className="ink">{ghost}</g>}
          {chars.map(({ c, st }, k) => (
            <g key={k}>
              {st.sit && <Chair x={st.x} />}
              <Stickman x={st.x} y={st.y} pose={st.pose} scale={st.s} facing={st.facing} look={c.look} expr={st.expr} blink={blinkAt(f, k + idx) && st.expr !== "shocked"} />
            </g>
          ))}
          {torch && (
            <mask id={`torch${idx}`}>
              <rect x={-400} y={-400} width={1880} height={2800} fill="#fff" />
              <path d={`M${mh[0] + (main?.facing ?? 1) * 40} ${mh[1] + 90} L${mh[0] + (main?.facing ?? 1) * 1100} ${mh[1] - 340} L${mh[0] + (main?.facing ?? 1) * 1100} ${mh[1] + 640} Z`} fill="#000" filter={`url(#soft${idx})`} />
              <circle cx={mh[0]} cy={mh[1] + 60} r={190} fill="#000" opacity={0.6} filter={`url(#soft${idx})`} />
            </mask>
          )}
          <rect x={-400} y={-400} width={1880} height={2800} fill={spec.lighting === "moonlight" ? "#06102a" : "#000"} opacity={dark} mask={torch ? `url(#torch${idx})` : undefined} />
        </g>
        <rect width={1080} height={1920} fill="#fff" opacity={flash * 0.45} />
      </svg>
    </AbsoluteFill>
  );
};

/* ---------- branding, captions, grain, end card ---------- */
export const channel: { name?: string; cta?: string; showBug?: boolean } = (project as { channel?: object }).channel ?? {};
export const MoonMark: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 100 100">
    <defs><mask id="crescentS"><rect width={100} height={100} fill="#fff" /><circle cx={64} cy={38} r={36} fill="#000" /></mask></defs>
    <circle cx={50} cy={50} r={44} fill={C.mint} mask="url(#crescentS)" />
  </svg>
);
export const ChannelBug: React.FC = () => {
  const f = useCurrentFrame();
  if (!channel.showBug || !channel.name) return null;
  const opacity = interpolate(f, [24, 40, starts[6] - 10, starts[6]], [0, 0.85, 0.85, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", top: 250, left: 60, display: "flex", alignItems: "center", gap: 16, opacity, padding: "12px 22px 12px 14px", borderRadius: 999, background: "rgba(0,0,0,.35)", border: "1.5px solid rgba(125,255,196,.35)" }}>
        <MoonMark size={52} />
        <div style={{ color: "#fff", fontFamily: "Helvetica Neue, Arial", fontWeight: 700, fontSize: 26, letterSpacing: 3.5, textTransform: "uppercase", lineHeight: 1.1 }}>{channel.name}</div>
      </div>
    </AbsoluteFill>
  );
};
export const Grain: React.FC = () => {
  const f = useCurrentFrame();
  const specks = [];
  for (let i = 0; i < 40; i++) specks.push(<circle key={i} cx={random(`sx${f}-${i}`) * 1080} cy={random(`sy${f}-${i}`) * 1920} r={1 + random(`sr${f}-${i}`) * 2} fill="#fff" opacity={0.12} />);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width={1080} height={1920} style={{ position: "absolute" }}>{specks}<rect x={0} y={(f * 23) % 1920} width={1080} height={3} fill="#fff" opacity={0.05} /></svg>
      <AbsoluteFill style={{ background: "repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0px, rgba(0,0,0,.18) 2px, transparent 2px, transparent 5px)" }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,.85) 100%)", opacity: 0.9 + random(`fk${f}`) * 0.1 }} />
    </AbsoluteFill>
  );
};
const HIGHLIGHT = new Set(((project as { highlights?: string[] }).highlights ?? []).map((h) => h.toLowerCase()));
const cleanW = (w: string) => w.replace(/[^\p{L}-]/gu, "");
export const Captions: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const i = words.findIndex((w, k) => t >= w.start - 0.03 && t < Math.min(words[k + 1]?.start ?? Infinity, w.end + 0.45));
  if (i < 0) return null;
  const w = words[i];
  const pop = interpolate(t - w.start, [0, 0.07, 0.16], [0.6, 1.12, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const hl = HIGHLIGHT.has(cleanW(w.w).toLowerCase());
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 430 }}>
      <div style={{ transform: `scale(${pop}) rotate(${(random(`tilt${i}`) - 0.5) * 6}deg)`, fontFamily: "'Arial Rounded MT Bold', 'Helvetica Neue', Arial, sans-serif", fontWeight: 900, fontSize: 136, letterSpacing: 1, color: hl ? C.mint : "#f7e93b", WebkitTextStroke: "16px #0e0e10", paintOrder: "stroke fill", textShadow: "0 8px 0 #0e0e10, 0 10px 24px rgba(0,0,0,.6)", whiteSpace: "nowrap", maxWidth: 1000 }}>
        {w.w.replace(/[.,…!?]+$/u, "")}
      </div>
    </AbsoluteFill>
  );
};
export const EndCard: React.FC = () => {
  const f = useCurrentFrame();
  const textIn = lerp(f, 6, 26, 0, 1), brandIn = lerp(f, 24, 42, 0, 1);
  return (
    <AbsoluteFill style={{ background: C.ink, alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 90 }}>
      <div style={{ opacity: textIn, color: C.mint, fontFamily: "Helvetica Neue, Arial", fontWeight: 800, fontSize: 78, textAlign: "center", padding: "0 80px", letterSpacing: 1, textShadow: "0 0 30px rgba(125,255,196,.35)" }}>
        {(project as { outroText?: string }).outroText}
      </div>
      {channel.name && (
        <div style={{ opacity: brandIn, transform: `translateY(${(1 - brandIn) * 20}px)`, display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
          <MoonMark size={120} />
          <div style={{ color: "#fff", fontFamily: "Helvetica Neue, Arial", fontWeight: 800, fontSize: 54, letterSpacing: 6, textTransform: "uppercase", textAlign: "center", lineHeight: 1.15 }}>{channel.name}</div>
          {channel.cta && <div style={{ color: "rgba(255,255,255,.7)", fontFamily: "Helvetica Neue, Arial", fontSize: 38, letterSpacing: 1 }}>{channel.cta}</div>}
        </div>
      )}
    </AbsoluteFill>
  );
};

/* ---------- place and time labels (scene 1: location · era; later scenes: their own label) ---------- */
export const PlaceLabel: React.FC<{ text: string; d: number }> = ({ text, d }) => {
  const f = useCurrentFrame();
  const end = Math.min(sec(3.4), d - 6);
  const o = interpolate(f, [6, 16, end - 10, end], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const shown = text.slice(0, Math.max(0, Math.floor((f - 6) * 1.6)));
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", top: 360, left: 60, right: 60, opacity: o, display: "flex" }}>
        <div style={{ borderLeft: `6px solid ${C.mint}`, background: "rgba(0,0,0,.55)", padding: "14px 24px", color: "#fff", fontFamily: "'Courier New', Courier, monospace", fontWeight: 700, fontSize: 40, letterSpacing: 2, textTransform: "uppercase", lineHeight: 1.25 }}>
          {shown}<span style={{ opacity: f % 20 < 10 ? 1 : 0 }}>▍</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- composition ---------- */
export const StoryReel: React.FC = () => {
  const scenes = plan.scenes.slice(0, 6);
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {scenes.map((spec, i) => (
        <Sequence key={i} from={starts[i]} durationInFrames={Math.max(1, starts[i + 1] - starts[i])}>
          <Scene spec={spec} d={Math.max(1, starts[i + 1] - starts[i])} idx={i} />
        </Sequence>
      ))}
      {scenes.map((spec, i) => {
        const text = (i === 0 ? [plan.location, plan.era].filter(Boolean).join(" · ") : spec.label || "").trim();
        return text ? (
          <Sequence key={`lb${i}`} from={starts[i]} durationInFrames={Math.max(1, starts[i + 1] - starts[i])}>
            <PlaceLabel text={text} d={Math.max(1, starts[i + 1] - starts[i])} />
          </Sequence>
        ) : null;
      })}
      <Sequence from={starts[6]} durationInFrames={OUTRO}><EndCard /></Sequence>
      <Grain />
      <ChannelBug />
      <Captions />
      <Audio src={staticFile("mix.wav")} />
    </AbsoluteFill>
  );
};
