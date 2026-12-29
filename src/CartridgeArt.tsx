import { memo, type CSSProperties, type ReactNode } from "react";
import { COLORS, lookOf } from "./looks";
import type { Look } from "./types";

/* Everything is drawn on 140 x 110. A square preview only sees x 15 to 125. */
const n = (v: number) => +v.toFixed(1);
const dot = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0z`;
const around = (count: number, at: (i: number) => [r: number, turn: number], x = 0, y = 0) =>
  "M" + Array.from({ length: count }, (_, i) => { const [r, t] = at(i); return `${n(x + r * Math.sin(t * 2 * Math.PI))} ${n(y - r * Math.cos(t * 2 * Math.PI))}`; }).join("L") + "z";
const spiky = (points: number, inner: number, outer: number, x = 0, y = 0) => around(points * 2, (i) => [i % 2 ? inner : outer, i / points / 2], x, y);
const star = (x: number, y: number, r: number) => spiky(5, r * 0.5, r, x, y);
const twinkle = (x: number, y: number, r: number) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}z`;
const wave = (y: number, high: number, from: number) => `M${from} ${y}q12 ${-high} 24 0${"t24 0".repeat(8)}V112H${from}z`;
const RAYS = Array.from({ length: 12 }, (_, i) => around(3, (p) => [p ? 110 : 0, (i + (p === 2 ? 0.5 : 0)) / 12], 70, 55)).join("");

/** A floor that runs to the horizon. */
const FLOOR = (() => {
  const rows = [68, 72, 78, 87, 101, 122];
  const x = (col: number, y: number) => n(70 + col * (y - 52) * 0.62);
  let d = "";
  for (let r = 0; r < 5; r++) for (let c = -9; c < 9; c++)
    if ((r + c) % 2 === 0) d += `M${x(c, rows[r])} ${rows[r]}H${x(c + 1, rows[r])}L${x(c + 1, rows[r + 1])} ${rows[r + 1]}H${x(c, rows[r + 1])}z`;
  return d;
})();
const HALFTONE = (() => {
  let d = "";
  for (let row = 0; row < 12; row++) for (let col = 0; col < 15; col++) {
    const x = col * 10 + (row % 2) * 5, y = row * 10;
    const r = Math.min(6.4, (x * 0.35 + y - 62) / 14);
    if (r > 0.8) d += dot(x, y, r);
  }
  return d;
})();

const Rays = <><path className="lite" d={RAYS} /><circle className="lite" cx="70" cy="55" r="41" /><circle className="pale" cx="70" cy="55" r="34" /></>;
const Waves = <><rect className="lite" width="140" height="110" /><circle className="pale" cx="70" cy="50" r="40" />
  <path className="base" d={wave(62, 15, -30)} /><path className="deep" d={wave(78, 15, -18)} /><path className="base" d={wave(94, 15, -26)} /></>;
const Checker = <><circle className="pale" cx="70" cy="52" r="43" /><path className="lite" d="M0 24h140v5H0zM0 36h140v3H0z" opacity=".5" />
  <path className="lite" d="M0 68h140v42H0z" /><path className="deep" d={FLOOR} /></>;
const Stars = <><path className="lite" d="M-10 84L104-10h52v26L30 120h-40z" />
  <path className="deep" d={star(21, 20, 10) + star(47, 9, 5) + star(121, 90, 11) + star(96, 102, 5)} />
  <path className="pale" d={star(118, 22, 10) + star(97, 8, 5) + star(24, 87, 11) + star(46, 102, 5) + star(9, 54, 5) + star(131, 57, 5)} /></>;
const Speed = <g transform="rotate(-24 70 55)" strokeLinecap="round">
  <path className="deep line" strokeWidth="9" d="M-30-8H40M96 14h90M-40 58H26M88 98h80M-20 118h50" />
  <path className="lite line" strokeWidth="9" d="M62-8h90M-30 14H74M-20 36h40M60 36h110M50 58h120M-30 78H60M84 78h90M-20 98h84M54 118h80" />
  <path className="pale line" strokeWidth="4" d="M-20 25H30M112 47h50M-20 68H14M96 88h50" />
</g>;
const Dots = <><path className="lite" d={HALFTONE} /><path className="deep" d={HALFTONE} transform="rotate(180 70 55)" opacity=".75" /></>;

/** The darker tone of each color. Picked by hand, because yellow mixed with a dark color turns murky. */
const DEEP: Record<string, string> = { green: "#4dbd74", yellow: "#ffad2b", orange: "#f27a37", red: "#d8486d", pink: "#ec78b6", purple: "#997ae2", blue: "#2c9bd6", white: "#9fd9c8" };
const TONES = new Map(Object.entries(COLORS).map(([name, color]) => [color, DEEP[name]]));

/** Three icons each, chosen to suit them. */
const PATTERNS: Record<string, ReactNode> = {
  laugh: Rays, bell: Rays, bomb: Rays, music: Waves, mic: Waves, heart: Waves, skull: Checker, gamepad: Checker, clapperboard: Checker,
  star: Stars, sparkles: Stars, ghost: Stars, flame: Speed, rocket: Speed, zap: Speed, cat: Dots, dog: Dots, pizza: Dots,
};

const spring = (x: number, y: number, turn: number) => <g transform={`translate(${x} ${y}) rotate(${turn})`} strokeLinecap="round">
  {["ink", "red"].map((c) => <path key={c} className={`line ${c}`} strokeWidth={c === "ink" ? 6.4 : 2.6} d="M-7 12H7L-7 7 7 2-7-3 7-8-7-13H7" />)}
</g>;
const ha = (x: number, y: number, turn: number, size: number) => <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`} strokeLinecap="round">
  {["ink", "cream"].map((c) => <path key={c} className={`line ${c}`} strokeWidth={c === "ink" ? 9 : 4} d="M-11-7V7M-3-7V7M-11 0h8M3 7L7-7l4 14M4.5 2.500h5" />)}
</g>;
const coin = (x: number, y: number, r: number) => <><circle className="ink" cx={x + 1.5} cy={y + 2} r={r + 1.2} /><circle className="gold edge" cx={x} cy={y} r={r} /><path className="cream line" strokeWidth="2.5" strokeLinecap="round" d={`M${x} ${y - r * 0.4}v${r * 0.8}`} /></>;
const planet = (x: number, y: number, r: number, color: string, ring?: boolean) => <g transform={`translate(${x} ${y}) rotate(-20)`}>
  <circle className={`${color} edge`} r={r} />{ring && <path className="line ink" strokeWidth="2.5" strokeLinecap="round" d={`M${-r} -1C${-r * 2.4} 5 ${r * 2.4} 5 ${r}-1`} />}
</g>;

/** BMO's own packs: what is behind the icon, and the small things a tiny preview leaves out. */
const SCENES: Record<string, [back: ReactNode, small: ReactNode]> = {
  memes: [
    <><path className="lite" d={RAYS} /><path className="orange" d={spiky(14, 40, 51, 72, 58)} /><path className="pale edge" d={spiky(14, 39, 50, 70, 55)} /></>,
    <>{ha(24, 20, -16, 1)}{ha(117, 91, -12, 1)}{spring(120, 23, 28)}{spring(20, 87, 28)}</>,
  ],
  editing: [
    <><path className="lite" d="M0 0h140L0 110z" />
      <g transform="rotate(-14 70 50)"><path className="ink" d="M-20 16h180v64H-20z" />
        <path className="pale" d="M-9 28h33v40H-9zM29 28h82v40H29zM116 28h33v40h-33z" />
        <path className="cream line" strokeWidth="5" strokeDasharray="6 6" d="M-20 22h180M-20 74h180" /></g></>,
    <><path className="cream edge" d="M-4 89h148v26H-4z" />
      <path className="gold edge" d="M8 95h30v8H8z" /><path className="pink edge" d="M38 95h44v8H38z" /><path className="green edge" d="M82 95h26v8H82z" /><path className="base edge" d="M108 95h24v8h-24z" />
      <path className="red edge" d="M108 81h12v7l-6 6-6-6z" /><path className="line ink" d="M114 94v17" strokeWidth="3" /></>,
  ],
  games: [
    <><path className="pale" d="M34 24h8v-8h56v8h8v8h8v40H26V32h8z" />
      <path className="lite" d="M0 70h10v-8h10v-8h12v8h10v8h56v-8h10v-8h12v8h10v8h10v40H0z" />
      <path className="deep" d="M0 88h140v22H0z" /><path className="ink" d="M0 85h140v3H0z" />
      <path className="base" d="M6 94h14v5H6zM34 94h14v5H34zM62 94h14v5H62zM90 94h14v5H90zM118 94h14v5h-14zM20 103h14v5H20zM48 103h14v5H48zM76 103h14v5H76zM104 103h14v5h-14z" /></>,
    <>{coin(22, 24, 8)}{coin(118, 24, 8)}{coin(20, 72, 6)}{coin(120, 72, 6)}
      <path className="cream" d="M60 6h4v4h-4zM88 5h3v3h-3zM5 40h4v4H5zM131 44h4v4h-4zM40 10h3v3h-3z" /></>,
  ],
  glorbi: [
    <><path className="deep" d="M0 0h140v110H0z" /><circle className="base" cx="70" cy="55" r="51" /><circle className="lite" cx="70" cy="55" r="41" /><path className="pink" d="M0 92q70-24 140 0v18H0z" />
      <path className="deep" opacity=".35" d={dot(30, 98, 5) + dot(104, 95, 4) + dot(76, 103, 6)} /></>,
    <>{planet(22, 23, 9, "gold", true)}{planet(119, 78, 7, "sky")}{planet(18, 72, 4.5, "pink")}
      <path className="cream edge" d={twinkle(117, 23, 11) + twinkle(33, 88, 7)} /><path className="cream" d={dot(50, 9, 1.8) + dot(92, 8, 1.4) + dot(8, 48, 1.6) + dot(131, 46, 1.8) + dot(101, 101, 1.5)} /></>,
  ],
};

/** The picture on a cartridge's label. Fills its parent. */
export const CartridgeArt = memo(function CartridgeArt({ id, look }: { id: string | null; look: Look | null }) {
  const { Icon, color } = lookOf(id, look);
  const [back, small] = (id && SCENES[id]) || [(look && Object.hasOwn(PATTERNS, look.icon) && PATTERNS[look.icon]) || Waves, null];
  const size = 58;
  const icon = (layer: string, strokeWidth: number) => <Icon className={layer} x={70 - size / 2} y={55 - size / 2} size={size} strokeWidth={strokeWidth} />;
  return (
    <span className="cart-art" style={{ "--c": color, "--deep": TONES.get(color) } as CSSProperties} data-white={color === COLORS.white || undefined} aria-hidden>
      <svg viewBox="0 0 140 110" preserveAspectRatio="xMidYMid slice">
        {back}
        <g className="cart-small">{small}</g>
        <g className="cart-icon">
          <g transform="translate(3 4)">{icon("drop", 7.4)}</g>
          {icon("drop", 7.4)}{icon("sticker", 5.2)}{icon("front", 2.1)}
        </g>
      </svg>
    </span>
  );
});
