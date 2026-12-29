import { Download, FolderOpen, Megaphone, Palette, Play, Plus, Search, Square, Trash2, Volume1, Volume2, VolumeX, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { backend } from "./backend";
import { Face, type Mood } from "./Bmo";
import { formatSize } from "./format";
import { Choice } from "./inputs";
import { Liquid } from "./Liquid";
import { COLORS, ICONS, lookOf, PLAIN } from "./looks";
import { useStable } from "./smooth";
import { draggingOut, dragOut, usePlayer, type Sounds } from "./sounds";
import type { Look, Made, Pack, Sound } from "./types";

const count = (n: number) => (n === 1 ? "1 sound" : `${n} sounds`);

const leftOut = ({ skipped }: Made) => (skipped ? ` ${skipped} didn't fit: 60 MB for one sound and 1000 sounds is the most.` : "");

/** Works wherever the focus is, also after the focused button has disappeared. */
function useEscape(close: () => void) {
  const latest = useStable(close);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && latest();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [latest]);
}

function Cartridge(props: { pack: Pack; selected: boolean; removing: boolean; percent?: number; onSelect: () => void; onGet: () => void; onRemove: () => void }) {
  const { pack, percent } = props;
  const installed = pack.sounds.length > 0;
  const getting = percent !== undefined;
  const { Icon, color } = lookOf(pack.id, pack.look);
  return (
    <li className="pack-slot">
      <div className="pack-lift" data-in={(installed && props.selected) || undefined} style={{ "--pack": color } as CSSProperties}>
        <button
          className="pack"
          data-installed={installed || undefined}
          aria-pressed={installed ? props.selected : undefined}
          aria-label={installed ? `Show ${pack.title}` : `Get ${pack.title}, ${formatSize(pack.bytes)}`}
          disabled={getting || props.removing}
          onClick={installed ? props.onSelect : props.onGet}
        >
          <AnimatePresence>{getting && <Liquid level={Math.max(percent, 4)} />}</AnimatePresence>
          <span className="pack-label">
            <Icon size={26} strokeWidth={2.4} />
            <b>{pack.title}</b>
            <small>{pack.about}</small>
          </span>
          <span className="pack-foot">
            {getting ? `${Math.floor(percent)}%`
              : props.removing ? "Removing..."
              : installed ? count(pack.sounds.length)
              : <><Download size={16} strokeWidth={2.8} /> Get, {formatSize(pack.bytes)}</>}
          </span>
        </button>
        {installed && !getting && !props.removing && (
          <button
            className="pack-remove"
            aria-label={`Remove ${pack.title}`}
            title="Remove this pack"
            onClick={props.onRemove}
          >
            <Trash2 size={15} strokeWidth={2.6} />
          </button>
        )}
      </div>
    </li>
  );
}

/** Pick an icon and a color, and see them on a cartridge right away. */
function LookPicker({ look, name, onChange }: { look: Look; name: string; onChange: (look: Look) => void }) {
  const { Icon, color } = lookOf(null, look);
  const group = useId();
  return (
    <div className="look">
      <div className="look-preview" style={{ background: color }} aria-hidden>
        <span className="pack-label"><Icon size={26} strokeWidth={2.4} /><b>{name.trim() || "Your pack"}</b></span>
      </div>
      <div className="look-options">
        <div role="radiogroup" aria-label="Icon">
          {Object.entries(ICONS).map(([id, Icon]) => (
            <label key={id} title={id}><input type="radio" name={`${group}icon`} aria-label={id} checked={look.icon === id} onChange={() => onChange({ ...look, icon: id })} /><Icon size={18} strokeWidth={2.4} /></label>
          ))}
        </div>
        <div role="radiogroup" aria-label="Color">
          {Object.entries(COLORS).map(([id, color]) => (
            <label key={id} className="swatch" title={id} style={{ background: color }}><input type="radio" name={`${group}color`} aria-label={id} checked={look.color === id} onChange={() => onChange({ ...look, color: id })} /></label>
          ))}
        </div>
      </div>
    </div>
  );
}

const Tile = memo(function Tile(props: {
  sound: Sound;
  /** How long it takes, while it plays. */
  playing: number | null;
  onPlay: (sound: Sound) => void;
  onDrag: (sound: Sound) => void;
  onReveal: (sound: Sound) => void;
}) {
  const { sound, playing } = props;
  const bars = sound.shape.map((h, i) => <i key={i} style={{ height: `${8 + (h / 255) * 92}%` }} />);
  return (
    <li
      className="tile"
      data-playing={playing !== null || undefined}
      draggable
      onDragStart={(e) => {
        // Windows takes over from here, with the real file.
        e.preventDefault();
        props.onDrag(sound);
      }}
    >
      <button className="tile-play" title={`${sound.name}. Click to listen, drag to your editor`} onClick={() => props.onPlay(sound)}>
        <span className="tile-icon">{playing !== null ? <Square size={13} strokeWidth={4} /> : <Play size={16} fill="currentColor" />}</span>
        <span className="tile-text">
          <b>{sound.name}</b>
          {bars.length > 0 && (
            <span className="wave-shape" aria-hidden>
              {bars}
              {playing !== null && <span className="wave-shape played" style={{ animationDuration: `${playing}s` }}>{bars}</span>}
            </span>
          )}
        </span>
        {sound.seconds !== null && <small>{sound.seconds.toFixed(1)} s</small>}
      </button>
      <button className="tile-more" aria-label={`Show ${sound.name} in its folder`} title="Show in folder" onClick={() => props.onReveal(sound)}><FolderOpen size={16} /></button>
    </li>
  );
});

export function SoundsPage({ sounds: s, onError, onNote }: { sounds: Sounds; onError: (e: unknown) => void; onNote: (text: string) => void }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const player = usePlayer(onError);
  const { current, installed } = s;
  const { load } = s;
  useEffect(() => void load(), [load]);

  const words = search.trim().toLowerCase();
  // Searching looks through every pack, because you rarely remember where a sound was.
  const groups = useMemo(() => {
    const pool = words ? installed.flatMap((p) => p.sounds) : current?.sounds ?? [];
    const found = pool.filter((x) => !words || words.split(/\s+/).every((w) => `${x.name} ${x.category}`.toLowerCase().includes(w)));
    const groups = new Map<string, Sound[]>();
    for (const sound of found) {
      const name = sound.category || "Other";
      groups.set(name, [...(groups.get(name) ?? []), sound]);
    }
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.packs, current?.title, words]);
  const all = [...groups.keys()];
  const shown = !words && category && groups.has(category) ? [category] : all;

  const play = useStable((sound: Sound) => {
    // Letting go on the same tile also counts as a click.
    if (draggingOut) return;
    if (player.playing?.path === sound.path) player.stop();
    else void player.play(sound.path);
  });
  // Without its tile there's no way to stop it.
  const lost = player.playing !== null && !shown.some((name) => groups.get(name)!.some((x) => x.path === player.playing!.path));
  const { stop } = player;
  useEffect(() => { if (lost) stop(); }, [lost, stop]);
  const drag = useStable((sound: Sound) => {
    player.stop();
    dragOut(sound).catch(onError);
  });
  const reveal = useStable((sound: Sound) => void backend.showInFolder(sound.path).catch(onError));

  // Looking at your own pack? Then that's probably the one you mean.
  const owns = installed.filter((p) => !p.id);
  const own = owns.find((p) => p === current) ?? (owns.length === 1 ? owns[0] : null);
  const missing = current?.id ? current.count - current.sounds.length : 0;
  const box = useRef<HTMLInputElement>(null);
  const offer = () => {
    const { icon, color } = own?.look ?? PLAIN;
    backend.offerPack(own?.title ?? "", own ? `${icon}, ${color}` : "").catch(onError);
  };

  const getting = Object.keys(s.progress).length > 0;
  const [mood, line]: [Mood, string] =
    getting ? ["busy", "BMO is fetching sounds"]
    : player.playing ? ["cheering", "Drag it to your editor!"]
    : installed.length ? ["happy", "Drag a sound to your editor!"]
    : ["happy", "Want some sounds?"];

  return (
    <motion.main className="stage sounds" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24, transition: { duration: 0.12 } }}>
      <div className="greeting">
        <div className="face-frame"><Face mood={mood} /></div>
        <h1 role="status">{line}</h1>
      </div>

      {s.packs && (
        <ul className="packs" aria-label="Sound packs">
          {s.packs.map((pack) => (
            <Cartridge
              key={pack.title}
              removing={s.removing === pack.title}
              pack={pack}
              selected={!words && pack === current}
              percent={pack.id ? s.progress[pack.id] : undefined}
              onSelect={() => { s.select(pack.title); setSearch(""); setCategory(null); }}
              onGet={() => void s.install(pack)}
              onRemove={() => {
                player.stop();
                s.setLeaving(pack);
              }}
            />
          ))}
          <li className="pack-slot">
            <div className="pack-lift">
              <button className="pack" data-new onClick={() => s.setMaking([])}>
                <span className="pack-label"><Plus size={26} strokeWidth={2.8} /><b>Your own pack</b><small>From sounds on your PC</small></span>
                <span className="pack-foot">Make one</span>
              </button>
            </div>
          </li>
        </ul>
      )}

      {s.packs && !installed.length && (
        <p className="hint">Packs are optional, so pick only what you like. Every sound in BMO's packs is free to use in your videos, no credit needed.</p>
      )}

      {current && (
        <section className="sound-list">
          <div className="sound-bar">
            <label className="search">
              <Search size={18} strokeWidth={2.6} />
              <input ref={box} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search all your packs" aria-label="Search all your packs" spellCheck={false} />
              {search && <button aria-label="Clear search" onClick={() => { setSearch(""); box.current?.focus(); }}><X size={16} /></button>}
            </label>
            <span className="slider listen">
              <button aria-label={player.volume ? "Mute" : "Unmute"} title={player.volume ? "Mute" : "Unmute"} onClick={player.toggleMute}>
                {player.volume === 0 ? <VolumeX size={20} /> : player.volume < 50 ? <Volume1 size={20} /> : <Volume2 size={20} />}
              </button>
              <input
                type="range" min={0} max={100} step={5} aria-label="How loud you hear the sounds" title="How loud you hear them here. The files stay the same." value={player.volume}
                style={{ "--level": `${player.volume}%` } as CSSProperties}
                onChange={(e) => player.changeVolume(Number(e.target.value))}
              />
            </span>
            {!words && !current.id && <button className="quiet" onClick={() => backend.pickSounds().then((p) => p && s.make(current.title, p, null).then((made) => made && onNote(`Added ${count(made.count)}.${leftOut(made)}`)), onError)}><Plus size={16} /> Add sounds</button>}
            {!words && missing > 0 && !(current.id! in s.progress) && <button className="quiet" onClick={() => void s.install(current)}><Download size={16} /> Get {missing} missing</button>}
            {!words && !current.id && <button className="quiet" onClick={() => s.setStyling(current)}><Palette size={16} /> Change look</button>}
          </div>
          {!words && all.length > 1 && (
            <div className="chips" role="radiogroup" aria-label="Category">
              <Choice group="sound-category" label="All" selected={shown.length > 1} onSelect={() => setCategory(null)} />
              {all.map((c) => <Choice key={c} group="sound-category" label={c} selected={shown.length === 1 && shown[0] === c} onSelect={() => setCategory(c)} />)}
            </div>
          )}
          {shown.map((name) => (
            <div key={name} className="sound-group">
              {(all.length > 1 || name !== "Other") && <h2>{name}</h2>}
              <ul className="tiles">
                {groups.get(name)!.map((sound) => (
                  <Tile key={sound.path} sound={sound} playing={player.playing?.path === sound.path ? player.playing.seconds : null} onPlay={play} onDrag={drag} onReveal={reveal} />
                ))}
              </ul>
            </div>
          ))}
          {words && !all.length && <p className="hint">BMO has no sound called "{search.trim()}".</p>}
        </section>
      )}

      {s.packs && (
        <div className="offer-pack">
          <button className="report-this" onClick={offer}><Megaphone size={18} /> You got a pack you want public?</button>
          <p className="hint">Tell us its name, icon, color, what it's for and where to download it. {own ? `BMO fills in "${own.title}" for you.` : owns.length ? "Click your own pack first and BMO fills in its name and look." : ""} This opens GitHub, and you need an account there.</p>
        </div>
      )}
    </motion.main>
  );
}

/** Names a pack and fills it with sounds from this PC. */
export function PackDialog({ sounds: s, onError, onNote }: { sounds: Sounds; onError: (e: unknown) => void; onNote: (text: string) => void }) {
  const paths = s.making!;
  const last = (path: string) => path.split(/[\\/]/).pop()!;
  // A single dropped folder already has a name.
  const [name, setName] = useState(() => (paths.length === 1 && !/\.\w{2,4}$/.test(paths[0]) ? last(paths[0]) : ""));
  const [look, setLook] = useState(PLAIN);
  const [busy, setBusy] = useState(false);
  const close = () => !busy && s.setMaking(null);
  useEscape(close);
  const add = (picked: string[] | string | null) => picked && s.setMaking([...new Set(paths.concat(picked))]);
  const make = async () => {
    setBusy(true);
    const made = await s.make(name, paths, look);
    if (made) onNote(`Your pack is ready, with ${count(made.count)}.${leftOut(made)}`);
    else setBusy(false);
  };
  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.form
        className="card dialog pack-dialog"
        role="dialog"
        aria-label="Make your own pack"
        initial={{ scale: 0.94 }}
        animate={{ scale: 1 }}
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <h2>Make your own pack</h2>
        <input className="pack-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of your pack" aria-label="Name of your pack" maxLength={50} autoFocus spellCheck={false} />
        <LookPicker look={look} name={name} onChange={setLook} />
        <div className="line">
          <button type="button" className="pick-folder" onClick={() => backend.pickSounds().then(add, onError)}>Choose sounds</button>
          <button type="button" className="pick-folder" onClick={() => backend.pickDir("").then(add, onError)}>Choose a folder</button>
        </div>
        {paths.length > 0
          ? <ul className="chosen">{paths.map((p) => <li key={p}>{last(p)}<button type="button" aria-label={`Leave out ${last(p)}`} onClick={() => s.setMaking(paths.filter((x) => x !== p))}><X size={15} /></button></li>)}</ul>
          : <p>You can also drop files or folders on BMO. Folders inside a folder become categories, and BMO makes copies, so your originals stay where they are.</p>}
        <div className="actions">
          <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
          <button className="primary" disabled={busy || !paths.length || !name.trim()}>Make pack</button>
        </div>
      </motion.form>
    </motion.div>
  );
}

/** Asks before a pack goes. */
export function RemoveDialog({ sounds: s, onNote }: { sounds: Sounds; onNote: (text: string) => void }) {
  const pack = s.leaving!;
  const { Icon, color } = lookOf(pack.id, pack.look);
  const close = () => s.setLeaving(null);
  useEscape(close);
  const remove = () => {
    close();
    void s.remove(pack).then((gone) => gone && onNote(`${pack.title} is removed. You can usually get it back from the Recycle Bin.`));
  };
  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="card dialog pack-dialog" role="alertdialog" aria-label={`Remove ${pack.title}?`} initial={{ scale: 0.94 }} animate={{ scale: 1 }}>
        <div className="leaving">
          <span className="leaving-icon" style={{ background: color }} aria-hidden><Icon size={28} strokeWidth={2.4} /></span>
          <h2>Remove {pack.title}?</h2>
        </div>
        <p>
          {pack.sounds.length === 1 ? "Its sound goes" : `Its ${pack.sounds.length} sounds go`} to the Recycle Bin. Are you still editing a video with {pack.sounds.length === 1 ? "it" : "them"}? Then your editor can't find {pack.sounds.length === 1 ? "it" : "them"} anymore.
          {pack.id && " You can always get this pack again."}
        </p>
        <div className="actions">
          <button className="secondary" autoFocus onClick={close}>Keep it</button>
          <button className="primary" onClick={remove}>Remove</button>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** Changes the icon and color of a pack you already made. */
export function LookDialog({ sounds: s }: { sounds: Sounds }) {
  const pack = s.styling!;
  const [look, setLook] = useState(pack.look ?? PLAIN);
  useEscape(() => s.setStyling(null));
  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="card dialog pack-dialog" role="dialog" aria-label={`Change the look of ${pack.title}`} initial={{ scale: 0.94 }} animate={{ scale: 1 }}>
        <h2>How should it look?</h2>
        <LookPicker look={look} name={pack.title} onChange={setLook} />
        <div className="actions">
          <button className="secondary" onClick={() => s.setStyling(null)}>Cancel</button>
          <button className="primary" autoFocus onClick={() => void s.style(pack, look)}>Save</button>
        </div>
      </motion.div>
    </motion.div>
  );
}
