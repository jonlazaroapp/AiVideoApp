// Story-specific places, props and extra ghosts for StoryReel.
// Sets are drawn in the same flat cartoon style: 1080×1920, floor line at y=1820,
// the wall/ceiling band at y≈440–530 (drawn by SetView for indoor sets).
// Keep the id lists in sync with app/workflow.mjs (LIB) and StoryReel.tsx.
import React from "react";
import { random } from "remotion";

const FLOOR = 1820;
const MOON = "#cfe0ff";
const WARM = "#f6c76b";
type Rect = { x: number; y: number; w: number; h: number };
export type PlaceDef = {
  wall: [string, string]; floor: [string, string];
  door: Rect; window?: Rect; mirror?: Rect; far?: [number, number, number];
  outdoor?: boolean; tv?: [number, number];
  customDoor?: boolean; customWindow?: boolean;
  draw: (night: boolean, f: number) => React.ReactNode;
  front?: (night: boolean, f: number) => React.ReactNode; // drawn over ghosts seen in openings (bars, frames)
};

const Glow: React.FC<{ x: number; y: number; r: number; o?: number; color?: string }> = ({ x, y, r, o = 0.35, color = WARM }) => (
  <circle className="noink" cx={x} cy={y} r={r} fill={color} opacity={o} />
);
const Flame: React.FC<{ x: number; y: number; f: number; seed: number; s?: number }> = ({ x, y, f, seed, s = 1 }) => {
  const k = 0.85 + random(`fl${seed}-${Math.floor(f / 3)}`) * 0.3;
  return (
    <g className="noink">
      <circle cx={x} cy={y - 10 * s} r={46 * s * k} fill={WARM} opacity={0.18} />
      <path d={`M${x} ${y - 30 * s * k} Q${x + 9 * s} ${y - 8 * s} ${x} ${y} Q${x - 9 * s} ${y - 8 * s} ${x} ${y - 30 * s * k} Z`} fill="#ffd27a" />
    </g>
  );
};
const Moon: React.FC<{ x: number; y: number; r?: number }> = ({ x, y, r = 60 }) => <circle className="noink" cx={x} cy={y} r={r} fill={MOON} opacity={0.9} />;

/* stone wall: rows of offset blocks */
const Stones: React.FC<{ x: number; y: number; w: number; h: number; row?: number; col?: number; night: boolean; seed: string }> = ({ x, y, w, h, row = 78, col = 150, night, seed }) => {
  const lines = [];
  for (let r = 0; r * row < h; r++) {
    const yy = y + r * row;
    lines.push(<line key={`h${r}`} x1={x} y1={yy} x2={x + w} y2={yy} stroke="#000" strokeOpacity={0.45} strokeWidth={4} />);
    for (let c = 0; c * col < w + col; c++) {
      const xx = x + c * col + (r % 2 ? col / 2 : 0);
      if (xx > x && xx < x + w) lines.push(<line key={`v${r}-${c}`} x1={xx} y1={yy} x2={xx} y2={Math.min(y + h, yy + row)} stroke="#000" strokeOpacity={0.45} strokeWidth={4} />);
      if (random(`${seed}${r}-${c}`) > 0.82 && xx + col / 2 < x + w && xx > x - col / 2) lines.push(<rect key={`b${r}-${c}`} className="noink" x={Math.max(x, xx + 6)} y={yy + 6} width={Math.min(col - 12, x + w - xx - 6)} height={Math.min(row - 12, y + h - yy - 6)} fill={night ? "#000" : "#fff"} opacity={0.08} />);
    }
  }
  return <g>{lines}</g>;
};

export const NEW_SETS: Record<string, PlaceDef> = {
  /* old Filipino ancestral house (bahay na bato): narra panels, capiz windows, wall of old mirror tiles */
  ancestral_house: {
    wall: ["#1f150e", "#8f6e4c"], floor: ["#150d07", "#6b4a2e"],
    door: { x: 60, y: 930, w: 230, h: 890 }, window: { x: 800, y: 640, w: 230, h: 430 }, mirror: { x: 390, y: 760, w: 330, h: 470 },
    customWindow: true,
    draw: (n) => (
      <g>
        <rect x={-400} y={1300} width={1880} height={520} fill={n ? "#170f09" : "#6e4f33"} />
        {Array.from({ length: 22 }).map((_, i) => <line key={i} x1={-380 + i * 90} y1={1300} x2={-380 + i * 90} y2={FLOOR} stroke="#000" strokeOpacity={0.4} strokeWidth={4} />)}
        <rect x={-400} y={1290} width={1880} height={22} fill={n ? "#2b1c10" : "#4e3420"} />
        {/* capiz sliding window, one panel slid open */}
        <rect x={786} y={626} width={258} height={458} fill="#2b1c10" />
        <rect x={800} y={640} width={230} height={430} fill={n ? "#0d1830" : "#9fc3e0"} />
        {n && <Moon x={940} y={720} r={34} />}
        <g>
          <rect x={800} y={640} width={120} height={430} fill="#3a2716" />
          {Array.from({ length: 4 }).map((_, c) => Array.from({ length: 7 }).map((_, r) => (
            <rect key={`${c}-${r}`} x={806 + c * 28} y={648 + r * 60} width={24} height={54} fill="#efe4c8" opacity={n ? 0.4 : 0.75} />
          )))}
        </g>
        {/* the wall of old mirror tiles */}
        <rect x={376} y={746} width={358} height={498} rx={6} fill="#3a2716" />
        <rect x={390} y={760} width={330} height={470} fill={n ? "#38433f" : "#9aa7a2"} />
        {[1, 2].map((c) => <line key={`mc${c}`} x1={390 + c * 110} y1={760} x2={390 + c * 110} y2={1230} stroke="#1c2220" strokeWidth={5} />)}
        {[1, 2, 3].map((r) => <line key={`mr${r}`} x1={390} y1={760 + r * 117} x2={720} y2={760 + r * 117} stroke="#1c2220" strokeWidth={5} />)}
        {Array.from({ length: 9 }).map((_, i) => <ellipse key={`sp${i}`} className="noink" cx={400 + random(`ms${i}`) * 310} cy={770 + random(`my${i}`) * 450} rx={14 + random(`mr${i}`) * 26} ry={10 + random(`mq${i}`) * 16} fill="#000" opacity={0.18} />)}
      </g>
    ),
    front: () => (
      <g className="noink">
        <path d="M400 1220 L560 770 L600 770 L440 1220 Z" fill="#fff" opacity={0.06} />
        {[1, 2].map((c) => <line key={`fc${c}`} x1={390 + c * 110} y1={760} x2={390 + c * 110} y2={1230} stroke="#1c2220" strokeWidth={5} />)}
        {[1, 2, 3].map((r) => <line key={`fr${r}`} x1={390} y1={760 + r * 117} x2={720} y2={760 + r * 117} stroke="#1c2220" strokeWidth={5} />)}
      </g>
    ),
  },

  /* old Spanish fort dungeon: stone blocks, low arch, iron-barred cell door, one oil lamp */
  stone_dungeon: {
    wall: ["#17150f", "#6f6757"], floor: ["#0d0c09", "#4a4438"],
    door: { x: 390, y: 1060, w: 300, h: 760 }, window: { x: 820, y: 720, w: 150, h: 110 }, customDoor: true, customWindow: true,
    draw: (n, f) => (
      <g>
        <Stones x={-400} y={530} w={1880} h={1290} night={n} seed="dg" />
        <path d="M-400 440 L-400 760 Q540 420 1480 760 L1480 440 Z" fill={n ? "#0b0a07" : "#3e392f"} />
        {/* cell opening with an arched stone frame */}
        <path d="M360 1820 L360 1150 Q540 990 720 1150 L720 1820 Z" fill="#2f2b22" />
        <path d="M390 1820 L390 1160 Q540 1030 690 1160 L690 1820 Z" fill="#030303" />
        {/* small barred air hole */}
        <rect x={808} y={708} width={174} height={134} fill="#2f2b22" />
        <rect x={820} y={720} width={150} height={110} fill={n ? "#0d1830" : "#7f9db5"} />
        {/* oil lamp on the wall */}
        <rect x={200} y={930} width={14} height={70} fill="#2a2016" />
        <path d="M180 930 L234 930 L224 880 L190 880 Z" fill="#3a2e1e" />
        <Flame x={207} y={905} f={f} seed={1} s={1.1} />
        <Glow x={207} y={900} r={260} o={n ? 0.12 : 0.05} />
        <path className="noink" d="M-400 1830 L1480 1830 L1480 1870 L-400 1870 Z" fill="#000" opacity={0.25} />
      </g>
    ),
    front: () => (
      <g>
        {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={410 + i * 50} y={1060} width={14} height={760} fill="#1b1d20" />)}
        <rect x={392} y={1240} width={296} height={16} fill="#1b1d20" />
        <rect x={392} y={1560} width={296} height={16} fill="#1b1d20" />
        <rect x={650} y={1380} width={26} height={40} rx={4} fill="#3a3c40" />
        {[0, 1, 2].map((i) => <rect key={`w${i}`} x={838 + i * 50} y={720} width={10} height={110} fill="#1b1d20" />)}
      </g>
    ),
  },

  /* old stone fort grounds at night (Intramuros): crenellated wall, arched gate, old lamp post */
  fort_grounds: {
    wall: ["#0b1426", "#9fbcd4"], floor: ["#17160f", "#69664f"], outdoor: true,
    door: { x: 420, y: 1350, w: 240, h: 470 }, far: [540, 1810, 0.48],
    draw: (n, f) => (
      <g>
        {n && <Moon x={830} y={640} r={70} />}
        <rect x={-400} y={1150} width={1880} height={670} fill={n ? "#2a271f" : "#8d8470"} />
        {Array.from({ length: 16 }).map((_, i) => <rect key={i} x={-380 + i * 120} y={1080} width={70} height={80} fill={n ? "#2a271f" : "#8d8470"} />)}
        <Stones x={-400} y={1160} w={1880} h={660} row={70} col={130} night={n} seed="fg" />
        <path d="M400 1820 L400 1380 Q540 1250 680 1380 L680 1820 Z" fill="#3a3528" />
        <path d="M420 1820 L420 1390 Q540 1280 660 1390 L660 1820 Z" fill="#050505" />
        {/* old Intramuros lamp post */}
        <rect x={150} y={1200} width={22} height={620} fill="#1a1a1c" />
        <path d="M126 1200 L196 1200 L186 1130 L136 1130 Z" fill="#2a2a2c" />
        <rect x={140} y={1140} width={42} height={52} fill={n ? WARM : "#cfd8dc"} opacity={n ? 0.9 : 0.6} />
        {n && <Glow x={161} y={1165} r={220} o={0.16 + random(`lp${Math.floor(f / 4)}`) * 0.03} />}
        {/* acacia silhouette */}
        <path d="M900 1180 Q980 900 1180 860 Q1300 900 1240 1000 Q1340 1050 1200 1110 Q1120 1170 1000 1150 Z" fill={n ? "#0c140f" : "#3c5a3c"} />
        <rect x={1020} y={1100} width={30} height={120} fill={n ? "#0c0c0a" : "#4a3a2a"} />
      </g>
    ),
  },

  /* building under construction, night shift: concrete frame, scaffolding, floodlight */
  construction_site: {
    wall: ["#0b0f18", "#8fb0c8"], floor: ["#24221f", "#6a655c"], outdoor: true,
    door: { x: 480, y: 1240, w: 220, h: 260 }, far: [590, 1495, 0.42],
    draw: (n, f) => (
      <g>
        {[520, 860, 1200, 1500].map((y, i) => <rect key={`s${i}`} x={-100} y={y} width={1280} height={40} fill={n ? "#45433f" : "#8d8a83"} />)}
        {[60, 420, 760, 1080].map((x, i) => <rect key={`c${i}`} x={x} y={500} width={70} height={1320} fill={n ? "#3c3a36" : "#a19d94"} />)}
        <rect x={480} y={1240} width={220} height={260} fill="#050505" />
        {/* rebar sticking out of the top */}
        {Array.from({ length: 10 }).map((_, i) => <line key={`r${i}`} x1={70 + i * 110} y1={520} x2={60 + i * 110 + (i % 2 ? 8 : -8)} y2={400} stroke="#7a5a40" strokeWidth={6} />)}
        {/* scaffolding */}
        {[200, 300].map((x) => <rect key={`p${x}`} x={x} y={540} width={12} height={1280} fill="#8a7d5a" />)}
        {[700, 1000, 1330, 1650].map((y) => <rect key={`q${y}`} x={190} y={y} width={130} height={12} fill="#8a7d5a" />)}
        <path d="M206 700 L306 1000 M306 1000 L206 1330 M206 1330 L306 1650" stroke="#8a7d5a" strokeWidth={10} />
        {/* floodlight and string of bare bulbs */}
        <rect x={860} y={540} width={90} height={60} rx={8} fill="#222" />
        {n && <path className="noink" d="M870 600 L520 1820 L1180 1820 L950 600 Z" fill="#fff6d8" opacity={0.08} />}
        <path d="M-60 900 Q200 960 420 900 Q600 960 760 900" stroke="#111" strokeWidth={4} fill="none" />
        {[60, 200, 330, 560, 690].map((x, i) => (
          <g key={`bb${i}`}><circle cx={x} cy={i % 2 ? 942 : 930} r={10} fill={n ? WARM : "#ddd"} />{n && <Glow x={x} y={i % 2 ? 942 : 930} r={60} o={0.2 + random(`bb${i}-${Math.floor(f / 5)}`) * 0.08} />}</g>
        ))}
        {/* cement mixer */}
        <ellipse cx={930} cy={1700} rx={110} ry={80} fill={n ? "#6a3d1f" : "#c46a2a"} />
        <rect x={880} y={1760} width={100} height={60} fill="#333" />
      </g>
    ),
  },

  /* big abandoned building today: grand columns, cracks, broken high window, debris */
  abandoned_building: {
    wall: ["#141416", "#8a8780"], floor: ["#0c0c0d", "#53514b"],
    door: { x: 340, y: 1100, w: 210, h: 720 }, window: { x: 680, y: 640, w: 230, h: 320 }, customWindow: true,
    draw: (n) => (
      <g>
        {[30, 880].map((x) => (
          <g key={x}>
            <rect x={x} y={530} width={150} height={1290} fill={n ? "#3b3a37" : "#c9c4b8"} />
            {[1, 2, 3].map((k) => <line key={k} x1={x + k * 37} y1={560} x2={x + k * 37} y2={1790} stroke="#000" strokeOpacity={0.3} strokeWidth={4} />)}
            <rect x={x - 20} y={520} width={190} height={40} fill={n ? "#45443f" : "#d8d2c4"} />
          </g>
        ))}
        <rect x={666} y={626} width={258} height={348} fill="#2a2926" />
        <rect x={680} y={640} width={230} height={320} fill={n ? "#0d1830" : "#9fc3e0"} />
        {n && <Moon x={840} y={710} r={34} />}
        <path d="M680 640 L760 720 L700 800 L740 960 L680 960 Z M910 640 L850 700 L910 760 Z" fill="#2a2926" />
        <path d="M600 560 L630 700 L590 820 L640 980 M220 1100 L260 1180 L230 1300" stroke="#000" strokeOpacity={0.55} strokeWidth={5} fill="none" />
        <path className="noink" d="M450 540 Q470 760 430 1040 Q420 760 380 540 Z" fill="#000" opacity={0.18} />
        {[[620, 1800, 70], [760, 1805, 46], [260, 1806, 40], [960, 1800, 60]].map(([x, y, r], i) => <ellipse key={i} cx={x} cy={y} rx={r} ry={r * 0.4} fill={n ? "#2c2b28" : "#7a766c"} />)}
        {n && <path className="noink" d="M690 960 L500 1820 L1000 1820 L900 960 Z" fill={MOON} opacity={0.07} />}
      </g>
    ),
  },

  /* old Filipino church: altar with crucifix and candles, pews, arched windows */
  church: {
    wall: ["#19141a", "#b9ab96"], floor: ["#0f0c0c", "#6d5c4c"],
    door: { x: 50, y: 980, w: 210, h: 840 }, window: { x: 830, y: 640, w: 160, h: 430 }, customWindow: true,
    draw: (n, f) => (
      <g>
        <path d="M816 1084 L816 700 Q910 600 1004 700 L1004 1084 Z" fill="#2a2018" />
        <path d="M830 1070 L830 706 Q910 620 990 706 L990 1070 Z" fill={n ? "#1a2240" : "#9fc3e0"} />
        {[["#7a2a2a", 0], ["#2a4a7a", 1], ["#a08030", 2]].map(([c, i]) => <rect key={String(i)} className="noink" x={840 + Number(i) * 50} y={760} width={40} height={300} fill={String(c)} opacity={n ? 0.35 : 0.55} />)}
        <rect x={340} y={1360} width={400} height={180} fill={n ? "#3a2a1e" : "#7a5a3c"} />
        <rect x={330} y={1340} width={420} height={40} fill="#e8e4da" />
        <rect x={528} y={720} width={24} height={420} fill={n ? "#4a3420" : "#6b4a2e"} />
        <rect x={440} y={820} width={200} height={24} fill={n ? "#4a3420" : "#6b4a2e"} />
        {[370, 430, 650, 710].map((x, i) => <g key={x}><rect x={x - 8} y={1270} width={16} height={70} fill="#f1ead8" /><Flame x={x} y={1268} f={f} seed={10 + i} /></g>)}
        {[1580, 1700].map((y) => <g key={y}><rect x={-60} y={y} width={500} height={34} fill={n ? "#2e2016" : "#6a4a30"} /><rect x={640} y={y} width={500} height={34} fill={n ? "#2e2016" : "#6a4a30"} /></g>)}
      </g>
    ),
  },

  /* old provincial hospital ward: green tiles, metal beds, curtain, IV stand */
  hospital_ward: {
    wall: ["#141c1a", "#a9c2b9"], floor: ["#0b100f", "#5d6e68"],
    door: { x: 60, y: 980, w: 220, h: 840 }, window: { x: 440, y: 680, w: 260, h: 300 },
    draw: (n) => (
      <g>
        <rect x={-400} y={1250} width={1880} height={570} fill={n ? "#16231f" : "#7fa597"} />
        {Array.from({ length: 8 }).map((_, i) => <line key={`t${i}`} x1={-400} y1={1250 + i * 75} x2={1480} y2={1250 + i * 75} stroke="#000" strokeOpacity={0.25} strokeWidth={3} />)}
        <rect x={160} y={540} width={300} height={22} rx={8} fill="#dfe9e6" /><rect x={640} y={540} width={300} height={22} rx={8} fill="#dfe9e6" />
        {[380, 760].map((x) => (
          <g key={x}>
            <rect x={x} y={1560} width={300} height={70} rx={10} fill="#e8ece9" />
            <rect x={x} y={1480} width={14} height={340} fill="#8a9a98" /><rect x={x + 286} y={1520} width={14} height={300} fill="#8a9a98" />
            <rect x={x + 20} y={1530} width={90} height={40} rx={14} fill="#f4f4f0" />
          </g>
        ))}
        <rect x={720} y={600} width={420} height={10} fill="#888" />
        <path d="M740 610 Q760 1100 740 1560 L1100 1560 Q1080 1100 1100 610 Z" fill={n ? "#3f5a52" : "#b7d1c6"} opacity={0.92} />
        {[800, 880, 960, 1040].map((x) => <line key={x} x1={x} y1={620} x2={x} y2={1550} stroke="#000" strokeOpacity={0.15} strokeWidth={4} />)}
        <rect x={330} y={1120} width={8} height={700} fill="#9aa" /><rect x={300} y={1120} width={70} height={8} fill="#9aa" />
        <rect x={350} y={1130} width={30} height={60} rx={8} fill="#e6f0f2" opacity={0.8} />
      </g>
    ),
  },

  /* public school classroom: blackboard, wooden armchairs, jalousie windows */
  classroom: {
    wall: ["#1a1a14", "#c4b892"], floor: ["#0f0e0b", "#6d6250"],
    door: { x: 50, y: 980, w: 210, h: 840 }, window: { x: 820, y: 700, w: 210, h: 380 }, customWindow: true,
    draw: (n) => (
      <g>
        <rect x={300} y={720} width={460} height={340} fill="#5a3e26" />
        <rect x={318} y={738} width={424} height={304} fill={n ? "#142619" : "#2f5a3e"} />
        <path d="M360 800 q40 -20 80 0 t80 0 M360 880 l140 0 M560 940 q30 30 70 0" stroke="#e8f0e8" strokeOpacity={0.5} strokeWidth={5} fill="none" />
        <rect x={806} y={686} width={238} height={408} fill="#4a3a28" />
        <rect x={820} y={700} width={210} height={380} fill={n ? "#0d1830" : "#9fc3e0"} />
        {Array.from({ length: 9 }).map((_, i) => <rect key={i} x={820} y={712 + i * 41} width={210} height={20} fill="#dfe8ea" opacity={n ? 0.25 : 0.55} />)}
        {[330, 560, 790].map((x) => (
          <g key={x}>
            <rect x={x} y={1600} width={150} height={20} fill={n ? "#3a2a1c" : "#8a6a44"} />
            <rect x={x + 120} y={1460} width={18} height={160} fill={n ? "#3a2a1c" : "#8a6a44"} />
            <rect x={x + 70} y={1500} width={90} height={14} fill={n ? "#4a3624" : "#9a7a52"} />
            <rect x={x + 10} y={1620} width={12} height={200} fill="#2a1f15" /><rect x={x + 126} y={1620} width={12} height={200} fill="#2a1f15" />
          </g>
        ))}
      </g>
    ),
  },

  /* Filipino cemetery at night: apartment-type niches, crosses, candles, a balete tree */
  cemetery: {
    wall: ["#0a1020", "#a7bfd0"], floor: ["#14150f", "#5a5a40"], outdoor: true,
    door: { x: 610, y: 1380, w: 150, h: 260 }, far: [540, 1760, 0.45],
    draw: (n, f) => (
      <g>
        {n && <Moon x={300} y={640} r={60} />}
        <rect x={-400} y={1080} width={760} height={560} fill={n ? "#3a3a3c" : "#b8b4aa"} />
        {Array.from({ length: 5 }).map((_, c) => Array.from({ length: 4 }).map((_, r) => (
          <rect key={`n${c}-${r}`} x={-380 + c * 145} y={1100 + r * 132} width={128} height={116} fill={n ? "#2c2c2e" : "#a6a298"} />
        )))}
        <path d="M580 1640 L580 1350 L685 1270 L790 1350 L790 1640 Z" fill={n ? "#45454a" : "#cfcabe"} />
        <rect x={610} y={1380} width={150} height={260} fill="#050505" />
        {[[160, 1700], [420, 1720], [880, 1690]].map(([x, y], i) => (
          <g key={i}><rect x={x - 10} y={y - 160} width={20} height={160} fill="#e8e4da" /><rect x={x - 50} y={y - 120} width={100} height={18} fill="#e8e4da" /></g>
        ))}
        {[[260, 1810], [520, 1815], [760, 1808], [1000, 1812]].map(([x, y], i) => <g key={`c${i}`}><rect x={x - 6} y={y - 40} width={12} height={40} fill="#f1ead8" /><Flame x={x} y={y - 42} f={f} seed={20 + i} s={0.8} /></g>)}
        <rect x={960} y={900} width={70} height={920} fill={n ? "#15120e" : "#4a3a2a"} />
        <path d="M800 1000 Q1000 700 1300 900 Q1200 1050 820 1060 Z" fill={n ? "#0f1a14" : "#2f5a3a"} />
        {Array.from({ length: 9 }).map((_, i) => <line key={`root${i}`} x1={880 + i * 30} y1={1040} x2={872 + i * 31} y2={1300 + (i % 3) * 120} stroke={n ? "#1a150f" : "#5a4a3a"} strokeWidth={6} />)}
      </g>
    ),
  },

  /* nipa hut (bahay kubo) in the province: bamboo, open window with a wooden prop, oil lamp */
  bahay_kubo: {
    wall: ["#1e170d", "#a88a5a"], floor: ["#130e07", "#7a6038"],
    door: { x: 60, y: 1000, w: 210, h: 820 }, window: { x: 600, y: 780, w: 320, h: 300 }, customWindow: true,
    draw: (n, f) => (
      <g>
        {Array.from({ length: 30 }).map((_, i) => <line key={`sw${i}`} x1={-400 + i * 64} y1={530} x2={-400 + i * 64 + 400} y2={1820} stroke="#000" strokeOpacity={0.12} strokeWidth={10} />)}
        {[300, 980].map((x) => <rect key={x} x={x} y={530} width={44} height={1290} fill={n ? "#3a2c16" : "#8a6a3a"} />)}
        <rect x={-400} y={530} width={1880} height={34} fill={n ? "#4a3a1c" : "#9a7a44"} />
        <rect x={586} y={766} width={348} height={328} fill={n ? "#3a2c16" : "#8a6a3a"} />
        <rect x={600} y={780} width={320} height={300} fill={n ? "#060a10" : "#9fc3e0"} />
        {n && Array.from({ length: 6 }).map((_, i) => <circle key={`ff${i}`} className="noink" cx={630 + random(`ff${i}`) * 260} cy={820 + random(`fy${i}`) * 220} r={4} fill="#d8ff7a" opacity={0.4 + random(`fo${i}-${Math.floor(f / 6)}`) * 0.6} />)}
        <path d="M586 766 L560 650 L960 650 L934 766 Z" fill={n ? "#5a4420" : "#a8844a"} />
        <line x1={900} y1={1094} x2={940} y2={660} stroke={n ? "#3a2c16" : "#7a5a2a"} strokeWidth={12} />
        <rect x={720} y={1640} width={180} height={18} fill={n ? "#3a2c16" : "#8a6a3a"} />
        <rect x={740} y={1658} width={12} height={162} fill="#2a1f10" /><rect x={868} y={1658} width={12} height={162} fill="#2a1f10" />
        <rect x={792} y={1590} width={36} height={50} rx={6} fill="#5a6a6a" />
        <Flame x={810} y={1588} f={f} seed={30} s={1.1} />
        {n && <Glow x={810} y={1580} r={300} o={0.1} />}
      </g>
    ),
  },
};

/* ---------- props: story objects placed on the floor ---------- */
export const PROP_KINDS = ["canopy_chair", "rocking_chair", "white_cross", "cctv_monitor", "candles", "coffin", "cement_pile", "aparador", "santo", "cradle", "wheelbarrow"] as const;
export type PropKind = (typeof PROP_KINDS)[number];
export const PROP_X: Record<string, number> = { left: 230, center: 540, right: 860, back_left: 330, back_right: 760 };

export const Prop: React.FC<{ kind: string; x: number; s: number; night: boolean; f: number; seed: number }> = ({ kind, x, s, night: n, f, seed }) => {
  const wood = n ? "#3a2416" : "#6b4428", dark = n ? "#24160c" : "#4a2e1a";
  const g = (body: React.ReactNode) => <g transform={`translate(${x},${FLOOR}) scale(${s})`}>{body}</g>;
  switch (kind) {
    case "canopy_chair": // antique narra chair with a hooded canopy back
      return g(<g>
        <path d="M-120 -330 L-120 -820 Q0 -960 120 -820 L120 -330 Z" fill={wood} />
        <path d="M-90 -360 L-90 -790 Q0 -900 90 -790 L90 -360 Z" fill={dark} />
        {[-50, 0, 50].map((k) => <line key={k} x1={k} y1={-380} x2={k} y2={-800 + Math.abs(k)} stroke="#000" strokeOpacity={0.35} strokeWidth={5} />)}
        <rect x={-150} y={-350} width={300} height={44} rx={10} fill={wood} />
        <rect x={-160} y={-470} width={30} height={150} rx={8} fill={wood} /><rect x={130} y={-470} width={30} height={150} rx={8} fill={wood} />
        <rect x={-140} y={-306} width={26} height={306} fill={dark} /><rect x={114} y={-306} width={26} height={306} fill={dark} />
      </g>);
    case "rocking_chair": // tumba-tumba
      return g(<g>
        <path d="M-170 -10 Q0 40 170 -10" stroke={dark} strokeWidth={16} fill="none" />
        <rect x={-110} y={-300} width={220} height={30} rx={8} fill={wood} />
        <rect x={-110} y={-270} width={18} height={260} fill={dark} /><rect x={92} y={-270} width={18} height={260} fill={dark} />
        <path d="M-110 -300 L-140 -720 L60 -720 L110 -300 Z" fill={wood} />
        <path d="M-95 -330 L-120 -690 L45 -690 L85 -330 Z" fill={n ? "#6a5a3a" : "#c8a874"} opacity={0.6} />
      </g>);
    case "white_cross":
      return g(<g>
        <rect x={-90} y={-60} width={180} height={60} fill={n ? "#9a988f" : "#d8d4c8"} />
        <rect x={-26} y={-620} width={52} height={560} fill="#f2efe6" />
        <rect x={-150} y={-500} width={300} height={50} fill="#f2efe6" />
        {n && <Glow x={0} y={-420} r={240} o={0.08} color="#ffffff" />}
      </g>);
    case "cctv_monitor": { // guard desk with an old CCTV monitor
      const st = random(`cv${seed}-${Math.floor(f / 2)}`);
      return g(<g>
        <rect x={-200} y={-330} width={400} height={30} fill={n ? "#3a3f45" : "#8a9299"} />
        <rect x={-180} y={-300} width={20} height={300} fill="#222" /><rect x={160} y={-300} width={20} height={300} fill="#222" />
        <rect x={-140} y={-560} width={280} height={230} rx={16} fill="#2a2a2c" />
        <rect x={-118} y={-540} width={236} height={170} rx={10} fill={`rgb(${120 + st * 60},${130 + st * 60},${130 + st * 60})`} className="noink" opacity={0.85} />
        {[0, 1, 2, 3].map((i) => <rect key={i} className="noink" x={-118} y={-540 + random(`cl${seed}${i}-${Math.floor(f / 2)}`) * 160} width={236} height={4} fill="#fff" opacity={0.35} />)}
        <circle cx={110} cy={-345} r={6} fill={Math.floor(f / 15) % 2 ? "#e33" : "#511"} />
        {n && <Glow x={0} y={-450} r={260} o={0.12} color="#bfe0ff" />}
      </g>);
    }
    case "candles":
      return g(<g>{[-80, -30, 20, 70].map((k, i) => <g key={k}><rect x={k - 9} y={-60 - (i % 2) * 30} width={18} height={60 + (i % 2) * 30} fill="#f1ead8" /><Flame x={k} y={-62 - (i % 2) * 30} f={f} seed={seed * 10 + i} /></g>)}</g>);
    case "coffin":
      return g(<g>
        <rect x={-260} y={-150} width={20} height={150} fill="#222" /><rect x={240} y={-150} width={20} height={150} fill="#222" />
        <path d="M-300 -160 L-260 -330 L260 -330 L300 -160 Z" fill={n ? "#4a3a2c" : "#8a7258"} />
        <rect x={-150} y={-310} width={180} height={50} rx={10} fill={n ? "#6a7a80" : "#b8c8d0"} opacity={0.6} />
        <rect x={-300} y={-170} width={600} height={24} fill={n ? "#3a2c20" : "#6a5440"} />
      </g>);
    case "cement_pile":
      return g(<g>
        <path d="M-220 0 Q-160 -170 -20 -190 Q130 -200 220 0 Z" fill={n ? "#55534e" : "#9c988f"} />
        <path className="noink" d="M-120 -80 Q-20 -150 80 -90" stroke="#000" strokeOpacity={0.2} strokeWidth={8} fill="none" />
        <rect x={60} y={-430} width={14} height={300} fill="#6a4a2a" transform="rotate(14 67 -280)" />
        <path d="M70 -140 L130 -130 L120 -60 L60 -80 Z" fill="#555" />
      </g>);
    case "aparador": // tall old wardrobe, one door ajar
      return g(<g>
        <rect x={-170} y={-820} width={340} height={800} fill={wood} />
        <rect x={-150} y={-790} width={145} height={740} fill={dark} />
        <rect x={5} y={-790} width={145} height={740} fill="#050505" />
        <path d="M5 -790 L60 -770 L60 -70 L5 -50 Z" fill={dark} />
        <rect x={-190} y={-850} width={380} height={40} fill={wood} />
        <rect x={-160} y={-20} width={30} height={20} fill={dark} /><rect x={130} y={-20} width={30} height={20} fill={dark} />
      </g>);
    case "santo": // religious statue in a glass case on a stand
      return g(<g>
        <rect x={-110} y={-400} width={220} height={400} fill={wood} />
        <rect x={-100} y={-820} width={200} height={420} fill={n ? "#24303a" : "#c8d8e0"} opacity={0.5} />
        <path d="M0 -760 Q40 -740 30 -700 L70 -420 L-70 -420 L-30 -700 Q-40 -740 0 -760 Z" fill={n ? "#a8a090" : "#e8e0cc"} />
        <circle cx={0} cy={-760} r={26} fill={n ? "#c8b890" : "#f0e0c0"} />
        <rect x={-110} y={-830} width={220} height={20} fill={wood} />
      </g>);
    case "cradle": // old wooden crib
      return g(<g>
        <rect x={-180} y={-380} width={360} height={30} fill={wood} />
        <rect x={-180} y={-150} width={360} height={30} fill={wood} />
        {Array.from({ length: 9 }).map((_, i) => <rect key={i} x={-170 + i * 42} y={-360} width={12} height={220} fill={wood} />)}
        <rect x={-190} y={-420} width={24} height={420} fill={dark} /><rect x={166} y={-420} width={24} height={420} fill={dark} />
      </g>);
    case "wheelbarrow":
      return g(<g>
        <path d="M-200 -200 L160 -200 L110 -80 L-150 -80 Z" fill={n ? "#4a5a6a" : "#5a7a9a"} />
        <circle cx={140} cy={-40} r={40} fill="#222" />
        <line x1={-150} y1={-90} x2={-260} y2={-20} stroke="#6a4a2a" strokeWidth={14} />
        <path className="noink" d="M-180 -200 Q-20 -250 140 -200" fill={n ? "#55534e" : "#9c988f"} />
      </g>);
    default: return null;
  }
};

/* ---------- extra ghosts ---------- */
export const EXTRA_GHOSTS = ["old_woman", "many_hands", "silhouettes"] as const;
export const ExtraGhost: React.FC<{ kind: string; x: number; y: number; s: number; f: number; opacity: number }> = ({ kind, x, y, s, f, opacity }) => {
  const sway = Math.sin(f / 22) * 5;
  switch (kind) {
    case "old_woman": // hunched old woman, long thin white hair, face hidden
      return (
        <g transform={`translate(${x + sway * 0.4},${y}) scale(${s})`} opacity={opacity}>
          <path d="M-130 0 L-110 -420 Q-60 -560 40 -540 L110 -400 L140 0 Z" fill="#d9d4c6" opacity={0.95} />
          <path d="M-20 -560 Q-10 -680 70 -660 Q140 -620 110 -520 L140 -260 L100 -300 L80 -200 L50 -300 L20 -180 L0 -320 L-40 -240 L-30 -420 Z" fill="#f4f2ec" />
          <ellipse cx={60} cy={-600} rx={50} ry={56} fill="#cfc8b8" />
          <path d="M20 -640 Q60 -690 110 -640 L120 -470 L90 -500 L60 -430 L30 -500 L10 -460 Z" fill="#f7f6f1" />
          <path d="M80 -470 L140 -330 L120 -320 L60 -450 Z" fill="#cfc8b8" />
        </g>
      );
    case "many_hands": { // arms reaching out through bars or a doorway
      const arms = [[-90, -520, -30], [80, -600, 25], [-40, -360, -55], [110, -300, 50], [10, -760, 8], [-120, -720, -18]];
      return (
        <g transform={`translate(${x},${y}) scale(${s})`} opacity={opacity}>
          {arms.map(([ax, ay, rot], i) => {
            const reach = Math.sin(f / (7 + i) + i) * 14;
            return (
              <g key={i} transform={`translate(${ax + reach},${ay}) rotate(${rot})`}>
                <rect x={-18} y={-10} width={36} height={260} rx={16} fill="#cfc9ba" />
                <ellipse cx={0} cy={270} rx={30} ry={26} fill="#ded8ca" />
                {[0, 1, 2, 3].map((k) => <rect key={k} x={-27 + k * 14} y={276} width={11} height={60 + (k % 3 === 0 ? 0 : 18)} rx={5} fill="#ded8ca" />)}
              </g>
            );
          })}
        </g>
      );
    }
    case "silhouettes": // a row of faint standing figures
      return (
        <g transform={`translate(${x},${y}) scale(${s})`} opacity={opacity * 0.75}>
          {[-300, -120, 60, 240].map((dx, i) => (
            <g key={i} transform={`translate(${dx + Math.sin(f / 30 + i) * 4},0) scale(${0.85 + (i % 2) * 0.1})`}>
              <path d="M-70 0 L-60 -560 Q0 -600 60 -560 L70 0 Z" fill="#c9cdd2" opacity={0.55} />
              <circle cx={0} cy={-640} r={62} fill="#dfe3e6" opacity={0.6} />
            </g>
          ))}
        </g>
      );
    default: return null;
  }
};
export const EXTRA_GHOST_HEIGHT: Record<string, number> = { old_woman: 680, many_hands: 800, silhouettes: 700 };
