import { ChevronLeft, ChevronRight, Download, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type WheelEvent } from "react";
import { Face, type Mood } from "./Bmo";
import { CartridgeArt } from "./CartridgeArt";
import { formatSize } from "./format";
import { Info } from "./Info";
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
  onSources: () => void;
}) {
  const s = props.sounds;
  const { slots, at, front } = s;
  const packs = s.packs!;
  const percentOf = (pack: Pack | null) => (pack?.id ? s.progress[pack.id] : undefined);
  /** In the console: yours, and not on its way in or out. */
  const isIn = (pack: Pack | null) => !!pack?.sounds.length && percentOf(pack) === undefined && !s.removing.includes(pack.title);
  const plugged = isIn(front);

  // Only a cartridge that just became yours clicks into the slot, not every one you pass.
  const before = useRef<string[] | null>(null);
  useEffect(() => {
    if (front && plugged && before.current && !before.current.includes(front.title)) playUi("insert");
    // One that couldn't be removed or completed was already yours.
    before.current = packs.filter((p) => isIn(p) || (p.sounds.length && before.current?.includes(p.title))).map((p) => p.title);
  });

  /** How far a cartridge is from the front. The row is a ring, so there's always a neighbor on both sides. */
  const awayFrom = (front: number, i: number) => {
    const away = (i - front + slots.length) % slots.length;
    return away > slots.length / 2 ? away - slots.length : away;
  };
  // The rays turn along with every step.
  const [way, setWay] = useState({ at, by: 0, turn: 0 });
  if (way.at !== at) {
    const by = awayFrom(way.at, at);
    setWay({ at, by, turn: way.turn + by });
  }

  const menu = useRef<HTMLElement>(null);
  const moved = () => playUi("move");
  // From far down in the list, you want to see what you're choosing. The D-pad steps too.
  const shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    menu.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [at]);
  const step = useStable((by: number) => {
    moved();
    props.onStep(by);
  });
  const pick = (title: string) => {
    if (title === slots[at]) return;
    moved();
    props.onPick(title);
  };
  const mark = useRef<HTMLButtonElement>(null);
  // The focus walks along, or Enter would take you back to where you came from.
  useEffect(() => { if (document.activeElement?.matches(".deck-mark")) mark.current?.focus({ preventScroll: true }); }, [at]);
  const start = () => {
    if (!front) s.setMaking([]);
    else if (!front.sounds.length && percentOf(front) === undefined) {
      void s.install(front);
      // Its button is about to go.
      mark.current?.focus({ preventScroll: true });
    }
  };

  useEffect(() => {
    let stepped = 0;
    const onKey = (e: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!by || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if ((e.target as Element).closest?.("input, textarea, select, [contenteditable]") || document.querySelector(".scrim")) return;
      e.preventDefault();
      // Holding the key walks along the row at a pace you can follow.
      if (e.repeat && e.timeStamp - stepped < 160) return;
      stepped = e.timeStamp;
      step(by);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  // Swiping over the row, with a finger, the mouse or a trackpad.
  const swiped = useRef(false);
  const swipe = {
    onPointerDown: (e: PointerEvent) => {
      if (e.button) return;
      const from = e.clientX;
      swiped.current = false;
      // On the window, because you may let go anywhere.
      const end = (e: globalThis.PointerEvent) => {
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        if (e.type === "pointercancel" || Math.abs(e.clientX - from) < 40) return;
        swiped.current = true;
        step(e.clientX < from ? 1 : -1);
      };
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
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
    <section ref={menu} className="menu" aria-label="Choose a pack" data-in={plugged || undefined} style={{ "--glow": colorOf(front), "--turn": -way.turn } as CSSProperties}>
      <header className="menu-top">
        <span className="menu-face"><Face mood={props.mood} /></span>
        <h1 role="status">{props.line}</h1>
        <span className="menu-count" aria-hidden>Select <b key={at}>{at + 1}</b><i>/{slots.length}</i></span>
        <Info label="Where do these sounds come from?">
          <b className="bubble-title">Free sounds, no AI</b>
          <span><b>No AI sounds.</b> We checked every source, and left out what was or looked AI-made.</span>
          <span><b>Royalty-free.</b> Use them in any video, no credit needed.</span>
          <span><b>From free sources.</b> Their makers gave them away for everyone to use.</span>
          <small>This is about BMO's packs, not the ones you make yourself.</small>
          <button className="bubble-link" onClick={props.onSources}>See every source</button>
        </Info>
      </header>

      <p className="only-heard" role="status">
        {`${front ? `${front.title}, ${front.kind}` : "Your own pack"}, ${at + 1} of ${slots.length}${!front ? "" : percent !== undefined ? ", downloading" : front.sounds.length ? `, ${count(front.sounds.length)}` : ", not downloaded"}`}
      </p>

      <div className="carts" onWheel={onWheel} {...swipe}>
        <div className="burst" aria-hidden><i /></div>
        <div className="deck-back" aria-hidden />
        {slots.map((title, i) => {
          const pack = packs[i] ?? null;
          const away = awayFrom(at, i);
          const far = Math.abs(away);
          const isFront = far === 0;
          const got = percentOf(pack);
          const leaving = pack !== null && s.removing.includes(pack.title);
          return (
            <div
              key={title}
              className="cart"
              data-front={isFront || undefined}
              data-around={awayFrom((at - way.by + slots.length) % slots.length, i) - way.by !== away || undefined}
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
                    <span className="cart-title"><b>{pack ? pack.title : "Your own pack"}</b>{pack && <small>{pack.kind}</small>}</span>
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
            : s.removing.includes(front.title) ? <span className="deck-state">Removing...</span>
            : front.sounds.length ? <span className="deck-state" data-ready><i className="deck-light" />{count(front.sounds.length)}, ready to drag</span>
            : <button className="deck-go" aria-label={`Get ${front.title}, ${size}`} onClick={start}><Download size={18} strokeWidth={3} /> Get, {size}</button>}
          <div className="deck-marks">
            {slots.map((title, i) => {
              const pack = packs[i] ?? null;
              return (
                <button
                  key={title}
                  ref={i === at ? mark : undefined}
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
      {front?.id === "glorbi" && <p className="deck-note">Sadly this is not the original Glorbi pack, due to copyright... Hopefully next update! - BMO</p>}
    </section>
  );
}
