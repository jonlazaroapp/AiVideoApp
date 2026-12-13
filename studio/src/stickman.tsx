// Jointed stickman rig with keyframed poses.
// Angles are degrees. Limbs: 0 = pointing straight down, positive = swung toward the facing side.
// lean: torso tilt forward (+) / back (−). head: extra tilt of the head on the neck.
import React from "react";
import { Easing, interpolate } from "remotion";

export type Pose = {
  lean: number; head: number;
  lSh: number; lEl: number; rSh: number; rEl: number;   // shoulders + elbows (elbow bends forward +)
  lHip: number; lKn: number; rHip: number; rKn: number; // hips + knees (knee bends backward +)
  crouch?: number;                                       // lowers the hip (px at scale 1)
};

export const POSES = {
  stand:   { lean: 0, head: 0, lSh: -8, lEl: 10, rSh: 8, rEl: 10, lHip: -4, lKn: 0, rHip: 4, rKn: 0 },
  sit:     { lean: 6, head: 0, lSh: 20, lEl: 40, rSh: 28, rEl: 45, lHip: 88, lKn: 85, rHip: 92, rKn: 95, crouch: 0 },
  sitLookUp: { lean: -8, head: -28, lSh: 15, lEl: 40, rSh: 22, rEl: 45, lHip: 88, lKn: 85, rHip: 92, rKn: 95 },
  sitLean: { lean: 22, head: 8, lSh: 35, lEl: 30, rSh: 40, rEl: 30, lHip: 90, lKn: 80, rHip: 94, rKn: 92 },
  sitSwat: { lean: 4, head: -10, lSh: 20, lEl: 40, rSh: 150, rEl: 40, lHip: 88, lKn: 70, rHip: 92, rKn: 110 },
  sitFlinch: { lean: -18, head: -10, lSh: 70, lEl: 90, rSh: 80, rEl: 95, lHip: 80, lKn: 70, rHip: 84, rKn: 80 },
  crossLeg: { lean: 4, head: 0, lSh: 25, lEl: 50, rSh: 30, rEl: 55, lHip: 95, lKn: 150, rHip: 85, rKn: 155, crouch: 0 },
  crossLegBack: { lean: -22, head: -8, lSh: -40, lEl: 10, rSh: -35, rEl: 10, lHip: 95, lKn: 150, rHip: 85, rKn: 155, crouch: 0 },
  doze:    { lean: 14, head: 30, lSh: 30, lEl: 70, rSh: 34, rEl: 75, lHip: 88, lKn: 88, rHip: 92, rKn: 92 },
  reach:   { lean: 18, head: 6, lSh: 20, lEl: 10, rSh: 95, rEl: 0, lHip: -6, lKn: 6, rHip: 10, rKn: 0 },
  freeze:  { lean: -6, head: -12, lSh: -18, lEl: 8, rSh: -14, rEl: 8, lHip: -6, lKn: 0, rHip: 6, rKn: 0 },
  scared:  { lean: -14, head: -16, lSh: 60, lEl: 110, rSh: 70, rEl: 115, lHip: -14, lKn: 10, rHip: 14, rKn: 4 },
  pull:    { lean: -16, head: 6, lSh: 75, lEl: 15, rSh: 80, rEl: 15, lHip: 18, lKn: 24, rHip: -16, rKn: 2 },
  peer:    { lean: 24, head: 14, lSh: 30, lEl: 40, rSh: 40, rEl: 45, lHip: 4, lKn: 14, rHip: 18, rKn: 22 },
} satisfies Record<string, Pose>;

const KEYS: (keyof Pose)[] = ["lean", "head", "lSh", "lEl", "rSh", "rEl", "lHip", "lKn", "rHip", "rKn", "crouch"];
const ease = Easing.bezier(0.45, 0, 0.25, 1);

export const mix = (a: Pose, b: Pose, t: number): Pose => {
  const o = {} as Pose;
  for (const k of KEYS) (o as Record<string, number>)[k] = (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * t;
  return o;
};

// keyframes: [frame, pose][] in ascending order; eases between neighbours.
export const posed = (f: number, keys: [number, Pose][]): Pose => {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [fa, pa] = keys[i], [fb, pb] = keys[i + 1];
    if (f <= fb) return mix(pa, pb, ease(interpolate(f, [fa, fb], [0, 1])));
  }
  return keys[keys.length - 1][1];
};

// Walk cycle; phase in radians (advance ~0.32/frame for a calm walk).
export const walk = (phase: number, stride = 1): Pose => {
  const s = Math.sin(phase), c = Math.cos(phase);
  return {
    lean: 5, head: 2 + Math.sin(phase * 2) * 1.5,
    lSh: -22 * s * stride, lEl: 18 + 8 * Math.max(0, -s), rSh: 22 * s * stride, rEl: 18 + 8 * Math.max(0, s),
    lHip: 26 * s * stride, lKn: Math.max(0, -c) * 38 * stride + 4,
    rHip: -26 * s * stride, rKn: Math.max(0, c) * 38 * stride + 4,
    crouch: -Math.abs(Math.sin(phase)) * 6,
  };
};

const rad = (d: number) => (d * Math.PI) / 180;

export type StickProps = {
  x: number; y: number;               // hip position
  pose: Pose;
  scale?: number; facing?: 1 | -1;
  color?: string; width?: number;
  look?: "kid" | "lola" | "woman" | "man";
  accent?: string;                   // dress / shawl colour
  opacity?: number;
  blink?: boolean;
};

const DIM = { torso: 118, neck: 16, head: 30, upper: 58, fore: 54, thigh: 70, shin: 70 };

export type Expr = "neutral" | "bored" | "worried" | "scared" | "shocked" | "sleepy";

const OUT = "#0e0e10";
const SKIN = "#f4f3ef", SHADE = "#cfcfca";
const OUTFIT = {
  kid:   { top: "#e3b23c", topDark: "#b98a22", legs: "#2f4f8f", hair: "#1b1714", shoe: "#2a2422" },
  lola:  { top: "#7a5478", topDark: "#583a57", legs: "#5a4636", hair: "#b9b6ae", shoe: "#2a2422" },
  woman: { top: "#3f6f9a", topDark: "#2c5072", legs: "#2b3350", hair: "#1b1714", shoe: "#1d1d1f" },
  man:   { top: "#4d5a4a", topDark: "#38432f", legs: "#3a3a40", hair: "#1b1714", shoe: "#1d1d1f" },
};

// Cartoon character: big white round head, expressive face, clothes, white gloves, bold outlines.
export const Stickman: React.FC<StickProps & { expr?: Expr }> = ({ x, y, pose, scale = 1, facing = 1, look = "kid", opacity = 1, blink, expr = "neutral" }) => {
  const o = OUTFIT[look];
  const R = look === "kid" ? 58 : 52;                     // head radius
  const dir = (deg: number) => [Math.sin(rad(deg)) * facing, Math.cos(rad(deg))] as const;
  const hip: [number, number] = [0, -(pose.crouch ?? 0)];
  const up = [Math.sin(rad(pose.lean)) * facing, -Math.cos(rad(pose.lean))];
  const T = DIM.torso * 0.92;
  const neck: [number, number] = [hip[0] + up[0] * T, hip[1] + up[1] * T];
  const hAng = pose.lean + pose.head;
  const hDir = [Math.sin(rad(hAng)) * facing, -Math.cos(rad(hAng))];
  const head: [number, number] = [neck[0] + hDir[0] * (R * 0.82), neck[1] + hDir[1] * (R * 0.82)];
  const shoulder: [number, number] = [neck[0] + up[0] * -14, neck[1] + up[1] * -14];
  const limb = (org: [number, number], a: number, b: number, L1: number, L2: number, bend: number) => {
    const d1 = dir(a); const j: [number, number] = [org[0] + d1[0] * L1, org[1] + d1[1] * L1];
    const d2 = dir(a + bend * b); const e: [number, number] = [j[0] + d2[0] * L2, j[1] + d2[1] * L2];
    return { j, e, d2 };
  };
  const armL = limb(shoulder, pose.lSh + pose.lean, pose.lEl, DIM.upper * 0.95, DIM.fore * 0.9, 1);
  const armR = limb(shoulder, pose.rSh + pose.lean, pose.rEl, DIM.upper * 0.95, DIM.fore * 0.9, 1);
  const legL = limb(hip, pose.lHip, pose.lKn, DIM.thigh, DIM.shin, -1);
  const legR = limb(hip, pose.rHip, pose.rKn, DIM.thigh, DIM.shin, -1);
  const P = (p: number[]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  const path3 = (a: number[], b: number[], c: number[]) => `M${P(a)} L${P(b)} L${P(c)}`;

  const tube = (d: string, w: number, fill: string, key?: string) => (
    <g key={key}>
      <path d={d} stroke={OUT} strokeWidth={w + 10} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path d={d} stroke={fill} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </g>
  );
  const glove = (p: number[]) => <circle cx={p[0]} cy={p[1]} r={15} fill="#fff" stroke={OUT} strokeWidth={5} />;
  const shoe = (p: number[]) => <ellipse cx={p[0] + facing * 9} cy={p[1] + 4} rx={20} ry={11} fill={o.shoe} stroke={OUT} strokeWidth={5} />;
  const arm = (a: typeof armL, back: boolean) => (
    <g opacity={back ? 0.92 : 1}>
      {tube(path3(shoulder, a.j, a.e), 26, back ? o.topDark : o.top)}
      {glove(a.e)}
    </g>
  );
  const leg = (l: typeof legL, back: boolean) => (
    <g>
      {tube(path3(hip, l.j, l.e), 28, o.legs)}
      {shoe(l.e)}
    </g>
  );

  // torso: a rounded hoodie/shawl/dress block along the spine
  const body = (() => {
    const w = look === "lola" ? 74 : 66;
    const nx = -up[1], ny = up[0]; // perpendicular
    const top = [neck[0] - up[0] * 6, neck[1] - up[1] * 6];
    const bot = [hip[0] + up[0] * -10, hip[1] + up[1] * -10];
    const flare = look === "kid" || look === "lola" ? 1.25 : 1.08;
    const pts = [
      [top[0] + nx * w * 0.42, top[1] + ny * w * 0.42],
      [top[0] - nx * w * 0.42, top[1] - ny * w * 0.42],
      [bot[0] - nx * w * 0.5 * flare, bot[1] - ny * w * 0.5 * flare],
      [bot[0] + nx * w * 0.5 * flare, bot[1] + ny * w * 0.5 * flare],
    ];
    const d = `M${P(pts[0])} Q${P([top[0] + up[0] * 14, top[1] + up[1] * 14])} ${P(pts[1])} L${P(pts[2])} Q${P([bot[0] - up[0] * 8, bot[1] - up[1] * 8])} ${P(pts[3])} Z`;
    const strings = look !== "lola" ? (
      <g stroke="#fff" strokeWidth={4} strokeLinecap="round">
        <line x1={top[0] + facing * 10} y1={top[1] + 6} x2={top[0] + facing * 10 + up[0] * -38} y2={top[1] + 6 + up[1] * -38} />
        <line x1={top[0] + facing * 24} y1={top[1] + 4} x2={top[0] + facing * 24 + up[0] * -32} y2={top[1] + 4 + up[1] * -32} />
      </g>
    ) : null;
    return <g><path d={d} fill={o.top} stroke={OUT} strokeWidth={6} strokeLinejoin="round" />{strings}</g>;
  })();

  // head + face
  const fx = facing;
  const ex = head[0] + fx * 16, ey = head[1] - 2;          // face centre, toward facing side
  const eyeA = [ex - 15, ey], eyeB = [ex + 15, ey];
  const closed = blink || expr === "sleepy";
  const eye = (p: number[], i: number) => {
    if (closed) return <path key={i} d={`M${p[0] - 8} ${p[1] + 2} q8 6 16 0`} stroke={OUT} strokeWidth={5} fill="none" strokeLinecap="round" />;
    if (expr === "scared" || expr === "shocked") return (
      <g key={i}><circle cx={p[0]} cy={p[1]} r={expr === "shocked" ? 12 : 10} fill="#fff" stroke={OUT} strokeWidth={4} /><circle cx={p[0] + fx * 2} cy={p[1] + 1} r={4} fill={OUT} /></g>
    );
    if (expr === "bored") return (
      <g key={i}><ellipse cx={p[0]} cy={p[1] + 2} rx={6} ry={8} fill={OUT} /><rect x={p[0] - 9} y={p[1] - 9} width={18} height={9} fill={SKIN} /><line x1={p[0] - 9} y1={p[1]} x2={p[0] + 9} y2={p[1]} stroke={OUT} strokeWidth={4} strokeLinecap="round" /></g>
    );
    return <ellipse key={i} cx={p[0]} cy={p[1]} rx={6} ry={9} fill={OUT} />;
  };
  const browY = ey - 20;
  const brows = (() => {
    const s = { stroke: OUT, strokeWidth: 6, strokeLinecap: "round" as const };
    const tilt = expr === "worried" || expr === "scared" ? 7 : expr === "bored" ? -1 : expr === "shocked" ? 0 : 2;
    const lift = expr === "shocked" ? -8 : expr === "bored" ? 5 : 0;
    // inner ends (toward centre) raise for worried/scared
    return (
      <g>
        <line x1={eyeA[0] - 10} y1={browY + lift + tilt} x2={eyeA[0] + 8} y2={browY + lift - tilt} {...s} />
        <line x1={eyeB[0] - 8} y1={browY + lift - tilt} x2={eyeB[0] + 10} y2={browY + lift + tilt} {...s} />
      </g>
    );
  })();
  const my = ey + 26;
  const mouth = (() => {
    const s = { stroke: OUT, strokeWidth: 5, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
    switch (expr) {
      case "shocked": return <ellipse cx={ex} cy={my + 4} rx={10} ry={14} fill={OUT} />;
      case "scared": return <path d={`M${ex - 14} ${my + 2} l7 -5 l7 5 l7 -5 l7 5`} {...s} />;
      case "worried": return <path d={`M${ex - 12} ${my + 4} q12 -10 24 0`} {...s} />;
      case "bored": return <path d={`M${ex - 13} ${my + 6} q6 -9 13 -6 q7 3 13 6`} fill="#fff" stroke={OUT} strokeWidth={5} strokeLinejoin="round" />;
      case "sleepy": return <ellipse cx={ex} cy={my + 2} rx={5} ry={6} fill={OUT} />;
      default: return <path d={`M${ex - 9} ${my} q9 4 18 0`} {...s} />;
    }
  })();
  const behind = -fx;
  const hair = look === "lola" ? (
    <circle cx={head[0] + behind * 26} cy={head[1] - R + 8} r={22} fill={o.hair} stroke={OUT} strokeWidth={5} />

  ) : null;
  const zzz = null;

  return (
    <g transform={`translate(${x},${y}) scale(${scale})`} opacity={opacity}>
      {arm(armL, true)}
      {leg(legL, true)}
      {body}
      {leg(legR, false)}
      {hair}
      <g>
        <clipPath id={`hc${Math.round(x)}${Math.round(y)}`}><circle cx={head[0]} cy={head[1]} r={R} /></clipPath>
        <circle cx={head[0]} cy={head[1]} r={R} fill={SKIN} />
        <circle cx={head[0] - fx * R * 0.32} cy={head[1] + R * 0.18} r={R} fill={SHADE} clipPath={`url(#hc${Math.round(x)}${Math.round(y)})`} opacity={0.55} />
        <circle cx={head[0] + fx * R * 0.12} cy={head[1] - R * 0.08} r={R * 0.92} fill={SKIN} clipPath={`url(#hc${Math.round(x)}${Math.round(y)})`} />
        <circle cx={head[0]} cy={head[1]} r={R} fill="none" stroke={OUT} strokeWidth={6} />
      </g>
      {brows}
      {[eyeA, eyeB].map(eye)}
      {mouth}
      {zzz}
      {arm(armR, false)}
    </g>
  );
};

// The faceless tall man: pale green suit on a long stick rig, nothing above the collar.
export const SuitStick: React.FC<{ x: number; y: number; scale?: number; phase?: number; walking?: boolean; facing?: 1 | -1; opacity?: number; armsUp?: number }> = ({ x, y, scale = 1, phase = 0, walking = false, facing = 1, opacity = 1, armsUp = 0 }) => {
  const swing = walking ? Math.sin(phase) : 0;
  const bob = walking ? -Math.abs(Math.sin(phase)) * 8 : 0;
  const suit = "#9cc9a6", dark = "#5d8268", skin = "#e8e2d4";
  const leg = (side: number, a: number) => (
    <g transform={`translate(${side * 34},470) rotate(${a})`}>
      <rect x={-17} y={0} width={34} height={240} rx={10} fill={dark} />
      <g transform={`translate(0,236) rotate(${Math.max(0, -a) * 0.9})`}>
        <rect x={-15} y={0} width={30} height={230} rx={10} fill={dark} />
        <rect x={-18} y={222} width={52} height={16} rx={6} fill="#20251f" />
      </g>
    </g>
  );
  const arm = (side: number, a: number) => (
    <g transform={`translate(${side * 112},30) rotate(${a})`}>
      <rect x={-20} y={0} width={40} height={270} rx={16} fill={suit} />
      <g transform="translate(0,262) rotate(-8)">
        <rect x={-17} y={0} width={34} height={230} rx={14} fill={suit} />
        <path d="M-14 222 q-4 70 6 128 l10 0 q2 -60 12 -128 Z" fill={skin} />
      </g>
    </g>
  );
  return (
    <g transform={`translate(${x},${y + bob * scale}) scale(${scale * facing},${scale})`} opacity={opacity} className="ink">
      {leg(-1, swing * 22)}
      {arm(1, -swing * 14 - armsUp)}
      {leg(1, -swing * 22)}
      <path d="M-120 20 Q-130 0 -60 -8 L60 -8 Q130 0 120 20 L105 520 L-105 520 Z" fill={suit} />
      <path d="M-30 -8 L0 160 L30 -8 Z" fill="#d9d4c4" />
      <path d="M-12 20 L0 150 L12 20 Z" fill="#3e5a46" />
      <path d="M-60 -8 L0 230 L-105 520 L-110 30 Z" fill={dark} opacity={0.35} />
      <ellipse cx={0} cy={-8} rx={34} ry={9} fill="#0b0c0c" />
      {arm(-1, swing * 14 + armsUp)}
    </g>
  );
};
