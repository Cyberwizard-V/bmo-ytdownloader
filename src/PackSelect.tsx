import { ChevronLeft, ChevronRight, Download, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, type CSSProperties, type PointerEvent, type WheelEvent } from "react";
import { Face, type Mood } from "./Bmo";
import { CartridgeArt } from "./CartridgeArt";
import { formatSize } from "./format";
import { Liquid } from "./Liquid";
import { lookOf } from "./looks";
import { useStable } from "./smooth";
import type { Sounds } from "./sounds";
import type { Pack } from "./types";
import { playUi } from "./ui-sounds";

const count = (n: number) => (n === 1 ? "1 sound" : `${n} sounds`);
const colorOf = (pack: Pack | null) => (pack ? lookOf(pack.id, pack.look).color : "#d5f8e4");

/** Choose a pack like a game on an old console. */
export function PackSelect(props: {
  sounds: Sounds;
  mood: Mood;
  line: string;
  onPick: (title: string) => void;
  onStep: (by: number) => void;
  onRemove: (pack: Pack) => void;
}) {
  const s = props.sounds;
  const { slots, at, front } = s;
  const packs = s.packs!;
  const percentOf = (pack: Pack | null) => (pack?.id ? s.progress[pack.id] : undefined);
  /** In the console: yours, and not on its way in or out. */
  const isIn = (pack: Pack | null) => !!pack?.sounds.length && percentOf(pack) === undefined && s.removing !== pack.title;
  const plugged = isIn(front);

  // Only a cartridge that just became yours clicks into the slot, not every one you pass.
  const before = useRef<string[] | null>(null);
  useEffect(() => {
    if (front && plugged && before.current && !before.current.includes(front.title)) playUi("insert");
    before.current = packs.filter(isIn).map((p) => p.title);
  });

  const step = useStable((by: number) => {
    playUi("move");
    props.onStep(by);
  });
  const pick = (title: string) => {
    if (title === slots[at]) return;
    playUi("move");
    props.onPick(title);
  };
  const start = () => {
    if (!front) s.setMaking([]);
    else if (!front.sounds.length && percentOf(front) === undefined) void s.install(front);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!by || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if ((e.target as Element).closest?.("input, textarea, select, [contenteditable]") || document.querySelector(".scrim")) return;
      e.preventDefault();
      step(by);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  // Swiping over the row, with a finger, the mouse or a trackpad.
  const from = useRef<number | null>(null);
  const swiped = useRef(false);
  const swipe = {
    onPointerDown: (e: PointerEvent) => { from.current = e.clientX; swiped.current = false; },
    onPointerUp: (e: PointerEvent) => {
      const moved = e.clientX - (from.current ?? e.clientX);
      from.current = null;
      if (Math.abs(moved) < 40) return;
      swiped.current = true;
      step(moved < 0 ? 1 : -1);
    },
  };
  const wheel = useRef({ sum: 0, last: 0, used: false });
  const onWheel = (e: WheelEvent) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const w = wheel.current;
    // One swipe is one step, however long the trackpad keeps rolling.
    if (e.timeStamp - w.last > 160) { w.sum = 0; w.used = false; }
    w.last = e.timeStamp;
    w.sum += e.deltaX;
    if (w.used || Math.abs(w.sum) < 50) return;
    w.used = true;
    step(Math.sign(w.sum));
  };

  const percent = percentOf(front);
  const size = front && formatSize(front.bytes);
  return (
    <section className="menu" aria-label="Choose a pack" data-in={plugged || undefined} style={{ "--glow": colorOf(front) } as CSSProperties}>
      <header className="menu-top">
        <span className="menu-face"><Face mood={props.mood} /></span>
        <h1 role="status">{props.line}</h1>
        <span className="menu-count" aria-hidden>Select <b key={at}>{at + 1}</b><i>/{slots.length}</i></span>
      </header>

      <div className="carts" onWheel={onWheel} {...swipe}>
        <div className="burst" aria-hidden><i /></div>
        <div className="deck-back" aria-hidden />
        {slots.map((title, i) => {
          const pack = packs[i] ?? null;
          // The row is a ring, so there's always a neighbor on both sides.
          let away = (i - at + slots.length) % slots.length;
          if (away > slots.length / 2) away -= slots.length;
          const far = Math.abs(away);
          const isFront = far === 0;
          const got = percentOf(pack);
          const leaving = pack !== null && s.removing === pack.title;
          return (
            <div
              key={title}
              className="cart"
              data-front={isFront || undefined}
              data-away={far > 2 || far * 2 === slots.length || undefined}
              data-in={(isFront && plugged) || undefined}
              data-leaving={leaving || undefined}
              style={{ "--side": Math.sign(away), "--far": far, "--pack": colorOf(pack), zIndex: 10 - Math.min(far, 5) } as CSSProperties}
            >
              <div className="cart-lift">
                {/* The buttons under it do the same, so a screen reader and Tab skip it. */}
                <button
                  className="cart-body"
                  aria-hidden
                  tabIndex={-1}
                  data-new={!pack || undefined}
                  data-getting={got !== undefined || undefined}
                  data-quiet={!isFront || undefined}
                  disabled={isFront && pack !== null && (pack.sounds.length > 0 || got !== undefined)}
                  title={pack?.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { if (!swiped.current) isFront ? start() : pick(title); }}
                >
                  {got !== undefined && <Liquid level={Math.max(got, 4)} />}
                  <span className="cart-grip" />
                  <span className="cart-label">
                    <span className="cart-picture">
                      {pack ? <CartridgeArt id={pack.id} look={pack.look} /> : <Plus size={46} strokeWidth={3.2} />}
                      {got !== undefined && <b className="cart-percent">{Math.floor(got)}%</b>}
                    </span>
                    <span className="cart-title"><b>{pack ? pack.title : "Your own pack"}</b></span>
                  </span>
                  <span className="cart-pins" />
                </button>
                {isFront && plugged && (
                  <button className="cart-remove" aria-label={`Remove ${pack!.title}`} title="Remove this pack" onClick={() => props.onRemove(pack!)}>
                    <Trash2 size={15} strokeWidth={2.6} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="deck">
        <button className="deck-step" data-quiet aria-label="Previous pack" onClick={() => step(-1)}><ChevronLeft size={28} strokeWidth={3.4} /></button>
        <div className="deck-middle">
          <p key={slots[at]} className="deck-about" title={front?.about}>{front ? front.about : "From sounds on your PC"}</p>
          {!front ? <button className="deck-go" data-new onClick={start}><Plus size={18} strokeWidth={3} /> Make one</button>
            : percent !== undefined ? <span className="deck-state">Downloading, {Math.floor(percent)}%</span>
            : s.removing === front.title ? <span className="deck-state">Removing...</span>
            : front.sounds.length ? <span className="deck-state" data-ready><i className="deck-light" />{count(front.sounds.length)}, ready to drag</span>
            : <button className="deck-go" aria-label={`Get ${front.title}, ${size}`} onClick={start}><Download size={18} strokeWidth={3} /> Get, {size}</button>}
          <div className="deck-marks">
            {slots.map((title, i) => {
              const pack = packs[i] ?? null;
              return (
                <button
                  key={title}
                  className="deck-mark"
                  data-quiet
                  data-have={!!pack?.sounds.length || undefined}
                  data-new={!pack || undefined}
                  aria-label={pack ? `Select ${title}` : "Select your own pack"}
                  aria-current={i === at || undefined}
                  title={pack ? title : "Your own pack"}
                  style={{ "--pack": colorOf(pack) } as CSSProperties}
                  onClick={() => pick(title)}
                ><i /></button>
              );
            })}
          </div>
        </div>
        <button className="deck-step" data-quiet aria-label="Next pack" onClick={() => step(1)}><ChevronRight size={28} strokeWidth={3.4} /></button>
      </div>
    </section>
  );
}
