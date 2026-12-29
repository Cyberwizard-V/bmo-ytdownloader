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

/* GlorbiVT's green alien cat, with one floppy ear. */
const HEAD = "M39 52C38 45 37 37 40 34C43 31 49 34 53 32C62 27.500 76 27.500 84 32C90 27 97 19 103 17C108 15.500 110 19 109 25C108 32 105 38 102.500 43C106 53 105 64 101 71C95 81 84 86 71 86C56 86 45 81 40 71C36.500 65 37.500 58 39 52z";
const BODY = "M49 76C44 88 40 99 38 114H107C106 99 101 86 94 74z";
const FEELERS = "M65 32C64.500 23 60 17 53 14M76 31.500C77 22 81 16 88 12.500";
const BALLS = dot(50.5, 12.5, 5.6) + dot(90.5, 11, 5.6);
const ALIEN = (
  <>
    <g className="cart-icon cart-hero"><g transform="translate(5.300 9) scale(.925)">
    <g transform="translate(3 4)"><path className="drop" strokeWidth="9" d={HEAD+BODY+BALLS}/><path className="line ink" strokeWidth="12" strokeLinecap="round" d={FEELERS}/></g>
    <path className="drop" strokeWidth="9.500" d={HEAD+BODY+BALLS}/><path className="line ink" strokeWidth="12.500" strokeLinecap="round" d={FEELERS}/>
    <path className="sticker" strokeWidth="5.500" d={HEAD+BODY+BALLS}/><path className="line cream" strokeWidth="9" strokeLinecap="round" d={FEELERS}/>
    <path className="line ink" strokeWidth="6.500" strokeLinecap="round" d={FEELERS}/><path className="line fur" strokeWidth="2.600" strokeLinecap="round" d={FEELERS}/>
    <path className="fur edge" d={BALLS}/><path className="fur-dark edge" d={BODY}/><path className="fur" d="M56 84C60 87 82 87 87 84C88 92 86 97 82 104L78.500 99 75 108 71 101 66.500 108 63.500 99 60 103C56 97 55 91 56 84z"/>
    <path className="fur edge" d={HEAD}/>
    <path className="fur-dark" d="M103.500 21.500C99 24 94.500 29 91 34C95 36 98 38.500 100 41.500C103 36 105 29 105 23.500C105 21.500 104.500 21 103.500 21.500zM42 37.500C46 38 49 37 52 35.500C49 38.500 46 42 43 46C41.500 43 41 40 42 37.500z"/>
    <path className="line fur-dark" strokeWidth="2.600" strokeLinecap="round" d="M63 34.500l1.500 6M70.500 33.500v7M78 35l-1.500 5.500"/>
    <path className="fur-lite" d="M71 64C64 63 55.500 67 56 74C56.500 80 64 82 71 81.500C78 82 86 80 86.500 74C87 67 78 63 71 64z"/>
    <path className="tongue edge" d="M64.500 73.500v5.500a6.300 6.300 0 0 0 12.600 0v-5.500z"/><path className="line ink" strokeWidth="1.600" strokeLinecap="round" d="M70.800 76v3.500"/>
    <path className="line ink" strokeWidth="2.500" strokeLinecap="round" d="M60.500 72q5 4.500 10.300 0q5.300 4.500 10.300 0"/>
    <path className="ink" d="M66.500 64.500q4.300-2 8.600 0q-.6 4.700-4.300 5.800q-3.700-1.100-4.300-5.800z"/>
    <ellipse className="ink" cx="54" cy="53.500" rx="9" ry="8.600"/><ellipse className="ink" cx="88" cy="56.500" rx="9" ry="7.600" transform="rotate(8 88 56.500)"/>
    <path className="cream" d={dot(51.5,50,2.7)+dot(55.6,54.8,1.3)+dot(85.2,53.3,2.7)+dot(89.6,57.6,1.3)}/>
    <path className="line cream" strokeWidth="1.500" strokeLinecap="round" d="M51 70.500L37 67.500M51 74.500L39 76.500M91 71L104 67.500M91 75L102 77.500"/>
    <path className="cream" d={dot(49,10.8,1.7)+dot(89,9.3,1.7)}/>
    </g></g>
  </>
);

/** BMO's own packs: what is behind the icon, the small things a tiny preview leaves out, and what replaces the icon. */
const SCENES: Record<string, [back: ReactNode, small: ReactNode, instead?: ReactNode]> = {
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
    <><path className="night" d="M0 0h140v110H0z"/><circle className="glow1" cx="70" cy="52" r="62"/><circle className="glow2" cx="70" cy="54" r="46"/>
    <path className="moon-dark" d="M0 86Q70 66 140 86V110H0z"/><path className="ink" d="M0 82Q70 62 140 82v3Q70 65 0 85z"/><path className="moon" d="M0 85Q70 65 140 85V96Q70 80 0 98z"/>
    <path className="moon-dark" d="M10 87.500a8 2.600-8 1 0 16-2a8 2.600-8 1 0-16 2zM114 84a7 2.400 8 1 0 14 2a7 2.400 8 1 0-14-2z"/><path className="moon" d="M22 102a7 2.400 0 1 0 14 0a7 2.400 0 1 0-14 0zM112 100a9 3 0 1 0 18 0a9 3 0 1 0-18 0z"/></>,
    <><g transform="translate(21 26) rotate(-20)"><circle className="gold edge" r="9.500"/><path className="line ink" strokeWidth="2.500" strokeLinecap="round" d="M-9.500-1C-23 5 23 5 9.500-1"/></g>
    <g><circle className="sky edge" cx="121" cy="47" r="6.500"/><path className="cream" opacity=".7" d={dot(119,45,1.6)}/></g><circle className="pink edge" cx="17" cy="62" r="4.500"/>
    <path className="cream edge" d={twinkle(121,20,10)}/><path className="cream" d={dot(36,11,1.7)+dot(70,7,1.5)+dot(8,44,1.5)+dot(27,49,1.3)+dot(132,33,1.6)+dot(110,62,1.4)+dot(10,9,1.3)+dot(131,66,1.7)}/></>,
    ALIEN,
  ],
};

/** The picture on a cartridge's label. Fills its parent. */
export const CartridgeArt = memo(function CartridgeArt({ id, look }: { id: string | null; look: Look | null }) {
  const { Icon, color } = lookOf(id, look);
  const [back, small, instead] = (id && SCENES[id]) || [(look && Object.hasOwn(PATTERNS, look.icon) && PATTERNS[look.icon]) || Waves, null];
  const size = 58;
  const icon = (layer: string, strokeWidth: number) => <Icon className={layer} x={70 - size / 2} y={55 - size / 2} size={size} strokeWidth={strokeWidth} />;
  return (
    <span className="cart-art" style={{ "--c": color, "--deep": TONES.get(color) } as CSSProperties} data-white={color === COLORS.white || undefined} aria-hidden>
      <svg viewBox="0 0 140 110" preserveAspectRatio="xMidYMid slice">
        {back}
        <g className="cart-small">{small}</g>
        {instead ?? <g className="cart-icon">
          <g transform="translate(3 4)">{icon("drop", 7.4)}</g>
          {icon("drop", 7.4)}{icon("sticker", 5.2)}{icon("front", 2.1)}
        </g>}
      </svg>
    </span>
  );
});
