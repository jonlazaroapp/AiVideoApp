import React from "react";
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  random,
  staticFile,
  useCurrentFrame,
  Easing,
} from "remotion";
import vo from "./data/vo.json";
import project from "../project.json";
import { Stickman, SuitStick, POSES, posed, walk, type Pose } from "./stickman";

export const FPS = 30;

type Word = { w: string; start: number; end: number };
const words = vo.words as Word[];

// Scene 2–6 start on the word at each anchor index (set in the editor app's timeline).
const anchors = (vo as { anchors?: number[] }).anchors ?? [];
if (anchors.length !== 5) throw new Error("vo.json needs 5 scene anchors");
const voEnd = words[words.length - 1].end;
const sec = (s: number) => Math.round(s * FPS);
const starts = [0, ...anchors.map((i) => sec(Math.max(0, words[i].start - 0.25))), sec(voEnd + 0.8)];
const OUTRO = sec(5.5);
export const totalFrames = starts[starts.length - 1] + OUTRO;

// palette
const C = {
  ink: "#07080b",
  wall: "#1a1712",
  wallDark: "#110f0c",
  wood: "#3b2a1c",
  bulb: "#f6c76b",
  crt: "#9fd8ff",
  suit: "#9cc9a6",
  suitDark: "#5d8268",
  skinPale: "#e8e2d4",
  mint: "#7dffc4",
};

const ease = Easing.bezier(0.45, 0, 0.2, 1);
const lerp = (f: number, a: number, b: number, from: number, to: number, e = ease) =>
  interpolate(f, [a, b], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });

/* ---------- shared pieces ---------- */

const Static: React.FC<{ w: number; h: number; seed: number; alpha?: number }> = ({ w, h, seed, alpha = 1 }) => {
  const bars = [];
  for (let i = 0; i < 70; i++) {
    const y = random(`y${seed}-${i}`) * h;
    const g = Math.floor(120 + random(`g${seed}-${i}`) * 135);
    bars.push(
      <rect key={i} x={0} y={y} width={w} height={1 + random(`h${seed}-${i}`) * 5}
        fill={`rgb(${g},${g},${g})`} opacity={0.25 + random(`o${seed}-${i}`) * 0.6} />
    );
  }
  return (
    <g opacity={alpha} className="noink">
      <rect width={w} height={h} fill="#6b7177" />
      {bars}
    </g>
  );
};

// A boxy 90s CRT. Screen origin is (x+40, y+40), size (w-80) x (h-110)
const CRT: React.FC<{ x: number; y: number; w: number; h: number; on: boolean; seed: number; showStatic?: boolean; glow?: number; children?: React.ReactNode }> = ({ x, y, w, h, on, seed, showStatic, glow = 1, children }) => {
  const sw = w - 80, sh = h - 110;
  return (
    <g transform={`translate(${x},${y})`} className="ink">
      {on && <ellipse className="noink" cx={w / 2} cy={h / 2} rx={w * 1.4} ry={h * 1.5} fill="url(#crtGlow)" opacity={0.55 * glow} />}
      <rect width={w} height={h} rx={22} fill="#2a2a2c" stroke="#111" strokeWidth={4} />
      <rect x={30} y={30} width={sw + 20} height={sh + 20} rx={26} fill="#0c0d0e" />
      <svg x={40} y={40} width={sw} height={sh} viewBox={`0 0 ${sw} ${sh}`}>
        {on ? (showStatic ? <Static w={sw} h={sh} seed={seed} /> : <rect width={sw} height={sh} fill={C.crt} opacity={0.85} />) : <rect width={sw} height={sh} fill="#0a0c0d" />}
        {children}
        <rect className="noink" width={sw} height={sh} fill="url(#screenShade)" />
      </svg>
      <circle cx={w - 50} cy={h - 32} r={9} fill={on ? "#e44" : "#411"} />
      <rect x={40} y={h - 40} width={160} height={12} rx={6} fill="#1b1b1d" />
      <line x1={w * 0.3} y1={0} x2={w * 0.1} y2={-140} stroke="#333" strokeWidth={5} />
      <line x1={w * 0.7} y1={0} x2={w * 0.9} y2={-150} stroke="#333" strokeWidth={5} />
    </g>
  );
};

// Headless tall man. Origin = top of shoulders, centered. ~ 230 wide, 900 tall
const SuitMan: React.FC<{ x: number; y: number; scale?: number; opacity?: number }> = ({ x, y, scale = 1, opacity = 1 }) => (
  <g transform={`translate(${x},${y}) scale(${scale})`} opacity={opacity}>
    {/* legs */}
    <path d="M-70 480 L-62 900 L-20 900 L-8 520 L8 520 L20 900 L62 900 L70 480 Z" fill={C.suitDark} />
    {/* jacket */}
    <path d="M-120 20 Q-130 0 -60 -8 L60 -8 Q130 0 120 20 L105 520 L-105 520 Z" fill={C.suit} />
    <path d="M-30 -8 L0 160 L30 -8 Z" fill="#d9d4c4" />
    <path d="M-12 20 L0 150 L12 20 Z" fill="#3e5a46" />
    <path d="M-60 -8 L0 230 L-105 520 L-110 30 Z" fill={C.suitDark} opacity={0.35} />
    {/* arms */}
    <path d="M-120 20 Q-150 250 -140 560 L-108 560 L-95 80 Z" fill={C.suit} />
    <path d="M120 20 Q150 250 140 560 L108 560 L95 80 Z" fill={C.suit} />
    {/* long pale hands */}
    <path d="M-140 560 q-6 70 6 120 l8 0 q4 -60 18 -120 Z" fill={C.skinPale} />
    <path d="M140 560 q6 70 -6 120 l-8 0 q-4 -60 -18 -120 Z" fill={C.skinPale} />
    {/* neck stump — nothing above the collar */}
    <ellipse cx={0} cy={-8} rx={34} ry={9} fill="#0b0c0c" />
  </g>
);

const Defs: React.FC = () => (
  <defs>
    <radialGradient id="crtGlow"><stop offset="0" stopColor={C.crt} stopOpacity={0.55} /><stop offset="1" stopColor={C.crt} stopOpacity={0} /></radialGradient>
    <radialGradient id="bulbGlow"><stop offset="0" stopColor={C.bulb} stopOpacity={0.7} /><stop offset="1" stopColor={C.bulb} stopOpacity={0} /></radialGradient>
    <radialGradient id="screenShade" cx="0.5" cy="0.45" r="0.75"><stop offset="0.55" stopColor="#000" stopOpacity={0} /><stop offset="1" stopColor="#000" stopOpacity={0.6} /></radialGradient>
    <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.bulb} stopOpacity={0.55} /><stop offset="1" stopColor={C.bulb} stopOpacity={0} /></linearGradient>
    <linearGradient id="dayLight" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c9c2b0" /><stop offset="1" stopColor="#7d7666" /></linearGradient>
  </defs>
);

// focus = [worldX, worldY, screenX, screenY]: puts that world point at that screen point.
const Frame: React.FC<{ children: React.ReactNode; zoom?: number; ox?: number; oy?: number; focus?: number[] }> = ({ children, zoom = 1, ox = 540, oy = 960, focus }) => (
  <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute" }}>
    <Defs />
    <style>{`.ink :is(rect,path,ellipse,circle):not(.noink):not(.noink *){stroke:#0e0e10;stroke-width:5px;stroke-linejoin:round}`}</style>
    <rect width={1080} height={1920} fill={C.ink} />
    <g transform={focus ? `translate(${focus[2]},${focus[3]}) scale(${zoom}) translate(${-focus[0]},${-focus[1]})` : `translate(${ox},${oy}) scale(${zoom}) translate(${-ox},${-oy})`}>{children}</g>
  </svg>
);
const mixPt = (t: number, a: number[], b: number[]) => a.map((v, i) => v + (b[i] - v) * t);

// Store interior used by scenes 2–6. tvOn toggles the glow.
const Store: React.FC<{ f: number; tvOn: boolean; seed: number; day?: boolean; dim?: number; children?: React.ReactNode }> = ({ f, tvOn, seed, day, dim = 1, children }) => {
  const flick = tvOn ? 0.85 + random(`fl${seed}`) * 0.15 : 0;
  return (
    <g>
      <g className="ink">
      <rect className="noink" x={-400} y={-400} width={1880} height={2800} fill={day ? "url(#dayLight)" : C.wall} />
      {/* ceiling beam */}
      <rect x={-400} y={300} width={1880} height={70} fill={day ? "#6b5a45" : C.wood} />
      {/* back doorway */}
      <rect x={90} y={520} width={250} height={820} fill={day ? "#3a342b" : "#030304"} />
      <rect x={78} y={508} width={274} height={14} fill={day ? "#5c4a36" : C.wood} />
      {/* shelves + candy jars */}
      {[640, 820, 1000].map((sy, r) => (
        <g key={sy}>
          <rect x={430} y={sy} width={600} height={16} fill={day ? "#6b5a45" : C.wood} />
          {!day && [0, 1, 2, 3, 4].map((j) => (
            <g key={j} transform={`translate(${470 + j * 112},${sy - 92})`}>
              <rect width={80} height={92} rx={14} fill="#c8d6d0" opacity={0.25} />
              <rect x={10} y={40} width={60} height={46} rx={8} fill={["#d6544a", "#e7b44a", "#5aa27a", "#c46fb0", "#e98a3d"][(j + r) % 5]} opacity={0.6} />
              <rect x={14} y={-10} width={52} height={14} rx={4} fill="#8a6b4a" />
            </g>
          ))}
        </g>
      ))}
      {/* ref with TV on top */}
      <rect x={640} y={1300} width={340} height={520} rx={18} fill={day ? "#a9a69c" : "#4a4840"} />
      {!day && <CRT x={650} y={1040} w={320} h={260} on={tvOn} seed={seed} glow={flick} />}
      {/* floor */}
      <rect x={-400} y={1820} width={1880} height={900} fill={day ? "#4a4236" : "#0d0b09"} />
      {/* bulb */}
      {!day && (
        <g>
          <line x1={540} y1={0} x2={540} y2={420} stroke="#222" strokeWidth={4} />
          <circle className="noink" cx={540} cy={430} r={300} fill="url(#bulbGlow)" opacity={0.6 * dim} />
          <path className="noink" d="M505 440 L120 1820 L960 1820 L575 440 Z" fill="url(#cone)" opacity={0.5 * dim} />
          <path d="M490 438 Q540 370 590 438 Z" fill="#2d3d6b" />
          <circle cx={540} cy={440} r={16} fill={C.bulb} opacity={dim} />
        </g>
      )}
      </g>
      {children}
      {/* darkness wash */}
      {!day && <rect x={-400} y={-400} width={1880} height={2800} fill="#000" opacity={0.1 + (1 - dim) * 0.6} />}
    </g>
  );
};

/* ---------- scenes ---------- */

const MIRA = { look: "kid" as const, accent: "#e7c35a" };
const LOLA = { look: "lola" as const, accent: "#7a5478" };
const WOMAN = { look: "woman" as const, accent: "#3f5f78" };
const blinkAt = (f: number, seed = 0) => (f + seed * 37) % 97 < 4;
const swingLegs = (p: Pose, f: number): Pose => ({ ...p, lKn: p.lKn + Math.sin(f / 6) * 18, rKn: p.rKn - Math.sin(f / 6) * 18 });

const Stool: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <g>
    <rect x={x - 62} y={y} width={124} height={20} rx={8} fill="#c0392b" />
    <path d={`M${x - 52} ${y + 20} L${x - 66} ${y + 180} M${x + 52} ${y + 20} L${x + 66} ${y + 180}`} stroke="#a23125" strokeWidth={10} strokeLinecap="round" />
  </g>
);
const Counter: React.FC = () => (
  <g>
    <rect x={40} y={1540} width={330} height={280} fill={C.wood} />
    <rect x={30} y={1528} width={350} height={18} rx={4} fill="#4a3624" />
  </g>
);
const Zzz: React.FC<{ f: number; x: number; y: number }> = ({ f, x, y }) => (
  <g fill="#cfc7b6" fontFamily="Helvetica Neue, Arial" fontWeight={700}>
    {[0, 1, 2].map((i) => {
      const t = ((f + i * 25) % 75) / 75;
      return <text key={i} x={x + t * 50 + i * 6} y={y - t * 120} fontSize={26 + i * 8} opacity={Math.sin(t * Math.PI) * 0.8}>z</text>;
    })}
  </g>
);
const Mosquito: React.FC<{ f: number; x: number; y: number }> = ({ f, x, y }) => (
  <g transform={`translate(${x + Math.sin(f / 3.1) * 40 + Math.sin(f / 1.3) * 8},${y + Math.cos(f / 2.3) * 24})`}>
    <circle r={4} fill="#111" />
    <ellipse cx={-5} cy={-5} rx={6} ry={3} fill="#bbb" opacity={0.5 + 0.4 * Math.sin(f * 2.5)} />
    <ellipse cx={5} cy={-5} rx={6} ry={3} fill="#bbb" opacity={0.5 + 0.4 * Math.cos(f * 2.5)} />
  </g>
);

// Mira on her stool by the TV. hip at (430, 1630).
const MX = 430, MY = 1630;

const S1Hook: React.FC<{ f: number; d: number }> = ({ f, d }) => {
  const on = f > 8;
  const zoom = lerp(f, 0, d, 1.3, 1.5);
  const pop = lerp(f, 8, 14, 0, 1);
  const pose = posed(f, [[0, POSES.crossLeg], [9, POSES.crossLeg], [16, POSES.crossLegBack], [50, POSES.crossLegBack], [90, POSES.crossLeg]]);
  return (
    <Frame zoom={zoom} focus={[640, 1080, 560, 960]}>
      <rect x={-400} y={1240} width={1880} height={1400} fill="#0d0e10" />
      {on && <ellipse cx={500} cy={1240} rx={520} ry={60} fill={C.crt} opacity={0.08} />}
      <g transform={`translate(710,1050) scale(${0.3 + pop * 0.7},1) translate(-710,-1050)`}>
        <CRT x={520} y={900} w={380} h={320} on={on} seed={f} showStatic />
      </g>
      <Stickman x={400} y={1235} pose={pose} scale={1.15} facing={1} opacity={on ? 1 : 0.3} expr={f < 9 ? "neutral" : f < 55 ? "shocked" : "worried"} blink={blinkAt(f) && f > 60} {...MIRA} />
    </Frame>
  );
};

const S2Store: React.FC<{ f: number; d: number }> = ({ f, d }) => {
  const zoom = lerp(f, 0, d, 1.28, 1.18);
  const swatAt = Math.max(30, d - 55);
  const mira = swingLegs(posed(f, [[0, POSES.sit], [swatAt, POSES.sit], [swatAt + 6, POSES.sitSwat], [swatAt + 12, POSES.sit], [swatAt + 18, POSES.sitSwat], [swatAt + 26, POSES.sit]]), f);
  const nod = Math.sin(f / 22);
  const lola = { ...POSES.doze, head: 22 + nod * 12, lean: 12 + nod * 4 };
  return (
    <Frame zoom={zoom} focus={[520, 1440, 540, 1000]}>
      <Store f={f} tvOn seed={f}>
        <Stickman x={150} y={1560} pose={lola} scale={1.05} facing={1} expr="sleepy" {...LOLA} />
        <Counter />
        <Zzz f={f} x={200} y={1250} />
        <Stool x={MX} y={MY} />
        <Stickman x={MX} y={MY} pose={mira} scale={1.05} facing={1} expr="bored" blink={blinkAt(f)} {...MIRA} />
        <Mosquito f={f} x={560} y={1330} />
      </Store>
    </Frame>
  );
};

const S3Doorway: React.FC<{ f: number; d: number }> = ({ f, d }) => {
  const walkStart = sec(1.4), walkEnd = walkStart + sec(1.3);
  const manX = lerp(f, walkStart, walkEnd, -40, 470, Easing.linear);
  const inView = f > walkStart && f < walkEnd;
  const turn = walkEnd + 6;
  const facing: 1 | -1 = f < turn ? 1 : -1;
  const mira = f < turn
    ? posed(f, [[0, POSES.sit], [walkStart + 10, POSES.sit], [walkEnd, { ...POSES.sit, head: -14 }]])
    : posed(f, [[turn, POSES.sit], [turn + 14, { ...POSES.sit, lean: 10, head: -4 }], [d, { ...POSES.sit, lean: 14, head: -8 }]]);
  const pan = lerp(f, walkEnd, walkEnd + 24, 0, 1);
  const focus = mixPt(pan, [300, 960, 540, 780], [430, 1440, 540, 1000]);
  const zoom = 1.3 + pan * 0.1;
  return (
    <Frame zoom={zoom} focus={focus}>
      <Store f={f} tvOn seed={f}>
        <svg x={90} y={520} width={250} height={820} viewBox="90 520 250 820" overflow="hidden">
          {inView && <SuitStick x={manX} y={470} scale={0.9} walking phase={f * 0.45} />}
        </svg>
        <Stickman x={150} y={1560} pose={{ ...POSES.doze, head: 26 + Math.sin(f / 22) * 10 }} scale={1.05} expr="sleepy" {...LOLA} />
        <Counter />
        <Stool x={MX} y={MY} />
        <Stickman x={MX} y={MY} pose={f < turn ? swingLegs(mira, f) : mira} scale={1.05} facing={facing} expr={f < walkEnd ? "bored" : "worried"} blink={blinkAt(f, 2) && f < turn} {...MIRA} />
      </Store>
    </Frame>
  );
};

const S4Ceiling: React.FC<{ f: number; d: number }> = ({ f, d }) => {
  const tilt = lerp(f, 0, d * 0.7, 0, 1);
  const focus = mixPt(tilt, [430, 1440, 540, 1000], [540, 330, 540, 700]);
  const handsIn = lerp(f, d * 0.35, d * 0.55, 0, 1);
  const shake = Math.sin(f * 0.9) * 1.2;
  const tremble = Math.sin(f * 1.7) * 1.5;
  const mira = posed(f, [[0, POSES.sitLean], [20, POSES.sitLookUp], [d, { ...POSES.sitLookUp, head: -34 }]]);
  return (
    <Frame zoom={1.35} focus={focus}>
      <g>
        <Store f={f} tvOn seed={f}>
          <Counter />
          <Stool x={MX} y={MY} />
          <Stickman x={MX + tremble} y={MY} pose={{ ...mira, lean: mira.lean + tremble }} scale={1.05} facing={-1} expr="scared" {...MIRA} />
          <g opacity={handsIn} transform={`translate(${shake},0)`}>
            <path d="M260 230 Q300 270 330 312 L380 312 Q340 250 300 210 Z" fill={C.suit} />
            <path d="M820 230 Q780 270 750 312 L700 312 Q740 250 780 210 Z" fill={C.suit} />
            {[0, 1, 2, 3].map((i) => <rect key={`l${i}`} x={330 + i * 14} y={298} width={11} height={70 + (i % 2) * 12} rx={5} fill={C.skinPale} />)}
            {[0, 1, 2, 3].map((i) => <rect key={`r${i}`} x={696 + i * 14} y={298} width={11} height={70 + ((i + 1) % 2) * 12} rx={5} fill={C.skinPale} />)}
          </g>
        </Store>
      </g>
    </Frame>
  );
};

const S5LightsOut: React.FC<{ f: number; d: number }> = ({ f, d }) => {
  const offAt = sec(1.5);
  const tvOn = f < offAt;
  const flash = lerp(f, offAt, offAt + 4, 1, 0);
  const reveal = lerp(f, offAt + sec(1.2), offAt + sec(2.2), 0, 1);
  const zoom = lerp(f, 0, d, 1.15, 1.3);
  // Lola walks to the TV, reaches, clicks it off, then shuffles away left.
  const leaveAt = offAt + 12;
  const lolaX = f < 24 ? lerp(f, 0, 24, 500, 600, Easing.linear) : f < leaveAt ? 600 : lerp(f, leaveAt, leaveAt + sec(3), 600, 120, Easing.linear);
  const lolaPose = f < 24 ? walk(f * 0.35, 0.6) : f < leaveAt ? posed(f, [[24, POSES.stand], [36, POSES.reach], [offAt + 4, POSES.reach], [leaveAt, POSES.stand]]) : walk(f * 0.3, 0.55);
  const lolaFacing: 1 | -1 = f < leaveAt ? 1 : -1;
  const lolaHip = 1820 - 140 * 1.15;
  const mira = posed(f, [[0, POSES.sit], [offAt, POSES.sit], [offAt + sec(1.3), { ...POSES.sit, head: -10, lean: -4 }], [offAt + sec(2.4), POSES.sitFlinch]]);
  return (
    <Frame zoom={zoom} focus={[680, 1420, 540, 1000]}>
      <Store f={f} tvOn={tvOn} seed={f} dim={tvOn ? 1 : 0.55}>
        <Counter />
        <defs><clipPath id="behindRef"><rect x={-400} y={0} width={1880} height={1820} /></clipPath></defs>
        <g opacity={reveal} clipPath="url(#behindRef)"><SuitStick x={810} y={1150} scale={1.6} /></g>
        <rect x={640} y={1300} width={340} height={520} rx={18} fill="#4a4840" />
        <CRT x={650} y={1040} w={320} h={260} on={tvOn} seed={f} />
        <Stool x={MX} y={MY} />
        <Stickman x={MX} y={MY} pose={mira} scale={1.05} facing={1} expr={f < offAt + sec(1.3) ? "neutral" : f < offAt + sec(2.4) ? "worried" : "shocked"} {...MIRA} />
        <Stickman x={lolaX} y={lolaHip} pose={lolaPose} scale={1.15} facing={lolaFacing} expr="neutral" blink={blinkAt(f, 3)} {...LOLA} />
      </Store>
      <rect width={1080} height={1920} fill="#fff" opacity={flash * 0.35} />
    </Frame>
  );
};

const S6Realize: React.FC<{ f: number; d: number }> = ({ f, d }) => {
  const arrive = sec(1.4), grab = arrive + 8, pullEnd = grab + sec(1.2);
  const womanX = lerp(f, 0, arrive, -120, 470, Easing.linear);
  const reachUp: Pose = { ...POSES.pull, lSh: 128, rSh: 134, lEl: 10, rEl: 8, lean: 4 };
  const pose = f < arrive ? walk(f * 0.32, 0.9)
    : posed(f, [[arrive, POSES.stand], [grab, reachUp], [pullEnd, { ...reachUp, lean: -14, lHip: 20, lKn: 24, rHip: -18 }], [pullEnd + 14, POSES.stand], [pullEnd + 34, POSES.peer]]);
  const pull = lerp(f, grab, pullEnd, 0, 140);
  const push = lerp(f, pullEnd + 30, d, 0, 1);
  const zoom = 1.1 + push * 1.1;
  const focus = mixPt(push, [650, 1430, 540, 1000], [930, 1170, 540, 900]);
  const hip = 1820 - 140 * 1.6;
  return (
    <Frame zoom={zoom} focus={focus}>
      <Store f={f} tvOn={false} seed={f} day>
        <rect x={980} y={1040} width={18} height={260} fill="#1f1b15" />
        <g transform={`translate(${-pull},0)`}><CRT x={650} y={1040} w={320} h={260} on={false} seed={0} /></g>
        <Stickman x={womanX + (f > grab ? -pull * 0.6 : 0)} y={hip} pose={pose} scale={1.6} facing={1} expr={f < pullEnd ? "neutral" : f < pullEnd + 40 ? "worried" : "shocked"} blink={blinkAt(f, 5) && f < pullEnd} {...WOMAN} />
      </Store>
    </Frame>
  );
};

const S7Outro: React.FC<{ f: number; d: number }> = ({ f, d }) => {
  const cut = sec(2.6);
  const textIn = lerp(f, cut + 10, cut + 30, 0, 1);
  if (f >= cut) {
    const brandIn = lerp(f, cut + 28, cut + 46, 0, 1);
    return (
      <AbsoluteFill style={{ background: C.ink, alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 90 }}>
        <div style={{ opacity: textIn, color: C.mint, fontFamily: "Helvetica Neue, Arial", fontWeight: 800, fontSize: 78, textAlign: "center", padding: "0 80px", letterSpacing: 1, textShadow: "0 0 30px rgba(125,255,196,.35)" }}>
          {project.outroText}
        </div>
        {channel.name && (
          <div style={{ opacity: brandIn, transform: `translateY(${(1 - brandIn) * 20}px)`, display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
            <MoonMark size={120} />
            <div style={{ color: "#fff", fontFamily: "Helvetica Neue, Arial", fontWeight: 800, fontSize: 54, letterSpacing: 6, textTransform: "uppercase", textAlign: "center", lineHeight: 1.15 }}>
              {channel.name}
            </div>
            {channel.cta && (
              <div style={{ color: "rgba(255,255,255,.7)", fontFamily: "Helvetica Neue, Arial", fontSize: 38, letterSpacing: 1 }}>{channel.cta}</div>
            )}
          </div>
        )}
      </AbsoluteFill>
    );
  }
  const reveal = lerp(f, sec(0.6), sec(1.4), 0, 1);
  return (
    <Frame zoom={2.6} ox={810} oy={1170}>
      <Store f={f} tvOn={false} seed={0} day>
        <CRT x={650} y={1040} w={320} h={260} on={false} seed={0}>
          {/* reflection in the dark glass: doorway + headless figure */}
          <g opacity={0.55}>
            <rect x={40} y={10} width={70} height={150} fill="#2a2722" />
            <g opacity={reveal}><SuitMan x={75} y={40} scale={0.17} /></g>
            <rect x={150} y={60} width={40} height={90} fill="#3a3730" opacity={0.6} />
          </g>
        </CRT>
      </Store>
    </Frame>
  );
};

/* ---------- channel branding ---------- */

const channel: { name?: string; cta?: string; showBug?: boolean } = (project as { channel?: object }).channel ?? {};

// Crescent moon with a small prompt cursor: the channel's mark.
const MoonMark: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 100 100">
    <defs>
      <mask id="crescent">
        <rect width={100} height={100} fill="#fff" />
        <circle cx={64} cy={38} r={36} fill="#000" />
      </mask>
    </defs>
    <circle cx={50} cy={50} r={44} fill={C.mint} mask="url(#crescent)" />
  </svg>
);

// Corner bug: top-left, below TikTok/Reels top tabs, clear of the right-side buttons.
const ChannelBug: React.FC = () => {
  const f = useCurrentFrame();
  if (!channel.showBug || !channel.name) return null;
  const outro = starts[6];
  const opacity = interpolate(f, [24, 40, outro - 10, outro], [0, 0.85, 0.85, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", top: 250, left: 60, display: "flex", alignItems: "center", gap: 16, opacity, padding: "12px 22px 12px 14px", borderRadius: 999, background: "rgba(0,0,0,.35)", border: "1.5px solid rgba(125,255,196,.35)" }}>
        <MoonMark size={52} />
        <div style={{ color: "#fff", fontFamily: "Helvetica Neue, Arial", fontWeight: 700, fontSize: 26, letterSpacing: 3.5, textTransform: "uppercase", lineHeight: 1.1 }}>
          {channel.name}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- overlays ---------- */

const Grain: React.FC = () => {
  const f = useCurrentFrame();
  const flicker = 0.9 + random(`fk${f}`) * 0.1;
  const specks = [];
  for (let i = 0; i < 40; i++) {
    specks.push(<circle key={i} cx={random(`sx${f}-${i}`) * 1080} cy={random(`sy${f}-${i}`) * 1920} r={1 + random(`sr${f}-${i}`) * 2} fill="#fff" opacity={0.12} />);
  }
  const lineY = (f * 23) % 1920;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width={1080} height={1920} style={{ position: "absolute" }}>
        {specks}
        <rect x={0} y={lineY} width={1080} height={3} fill="#fff" opacity={0.05} />
      </svg>
      <AbsoluteFill style={{ background: "repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0px, rgba(0,0,0,.18) 2px, transparent 2px, transparent 5px)" }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,.85) 100%)", opacity: flicker }} />
    </AbsoluteFill>
  );
};

const HIGHLIGHT = new Set(project.highlights.map((h) => h.toLowerCase()));
const clean = (w: string) => w.replace(/[^\p{L}-]/gu, "");

// group words into short caption chunks (max 4 words, break on pauses / punctuation)
const chunks: Word[][] = [];
{
  let cur: Word[] = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const gap = next ? next.start - w.end : 99;
    if (cur.length >= 4 || gap > 0.35 || /[.…,?]$/.test(w.w)) {
      chunks.push(cur);
      cur = [];
    }
  });
  if (cur.length) chunks.push(cur);
}

// One word at a time: big yellow cartoon captions with a thick black outline and a bounce.
const Captions: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const i = words.findIndex((w, k) => t >= w.start - 0.03 && t < Math.min(words[k + 1]?.start ?? Infinity, w.end + 0.45));
  if (i < 0) return null;
  const w = words[i];
  const age = t - w.start;
  const pop = interpolate(age, [0, 0.07, 0.16], [0.6, 1.12, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const tilt = (random(`tilt${i}`) - 0.5) * 6;
  const hl = HIGHLIGHT.has(clean(w.w).toLowerCase());
  const text = w.w.replace(/[.,…!?]+$/u, "");
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 430 }}>
      <div style={{
        transform: `scale(${pop}) rotate(${tilt}deg)`,
        fontFamily: "'Arial Rounded MT Bold', 'Helvetica Neue', Arial, sans-serif", fontWeight: 900, fontSize: 136, letterSpacing: 1,
        color: hl ? C.mint : "#f7e93b", WebkitTextStroke: "16px #0e0e10", paintOrder: "stroke fill",
        textShadow: "0 8px 0 #0e0e10, 0 10px 24px rgba(0,0,0,.6)", whiteSpace: "nowrap", maxWidth: 1000,
      }}>
        {text}
      </div>
    </AbsoluteFill>
  );
};

/* ---------- composition ---------- */

const SCENES = [S1Hook, S2Store, S3Doorway, S4Ceiling, S5LightsOut, S6Realize, S7Outro];

const Scene: React.FC<{ C: React.FC<{ f: number; d: number }>; d: number }> = ({ C: Comp, d }) => {
  const f = useCurrentFrame();
  const fadeIn = interpolate(f, [0, 8], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: fadeIn }}>
      <Comp f={f} d={d} />
    </AbsoluteFill>
  );
};

export const ManBehindTheScreen: React.FC<{ clean?: boolean }> = ({ clean }) => {
  const bounds = [...starts, totalFrames];
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {SCENES.map((S, i) => {
        const from = bounds[i];
        const d = (i === SCENES.length - 1 ? totalFrames : bounds[i + 1]) - from;
        return (
          <Sequence key={i} from={from} durationInFrames={d}>
            <Scene C={S} d={d} />
          </Sequence>
        );
      })}
      {/* clean = a picture for thumbnails: no grain, badge, captions or sound */}
      {!clean && <Grain />}
      {!clean && <ChannelBug />}
      {!clean && <Captions />}
      {!clean && <Audio src={staticFile("mix.wav")} />}
    </AbsoluteFill>
  );
};

export const SCENE_STARTS = starts;
