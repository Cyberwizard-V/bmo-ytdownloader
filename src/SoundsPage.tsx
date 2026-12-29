import { Clapperboard, Download, FolderOpen, Gamepad2, Laugh, Music, Play, Plus, Search, Square, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useMemo, useState } from "react";
import { backend } from "./backend";
import { Face, type Mood } from "./Bmo";
import { formatSize } from "./format";
import { Choice } from "./inputs";
import { Liquid } from "./Liquid";
import { useStable } from "./smooth";
import { dragOut, usePlayer, type Sounds } from "./sounds";
import type { Pack, Sound } from "./types";

const ICONS: Record<string, typeof Music> = { memes: Laugh, editing: Clapperboard, games: Gamepad2 };
const count = (n: number) => (n === 1 ? "1 sound" : `${n} sounds`);

function Cartridge(props: { pack: Pack; selected: boolean; percent?: number; onSelect: () => void; onGet: () => void }) {
  const { pack, percent } = props;
  const installed = pack.sounds.length > 0;
  const getting = percent !== undefined;
  const Icon = ICONS[pack.id ?? ""] ?? Music;
  return (
    <li className="pack-slot">
      <button
        className="pack"
        data-kind={pack.id ?? "own"}
        data-installed={installed || undefined}
        aria-pressed={installed ? props.selected : undefined}
        aria-label={installed ? `Show ${pack.title}` : `Get ${pack.title}, ${formatSize(pack.bytes)}`}
        disabled={getting}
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
            : installed ? count(pack.sounds.length)
            : <><Download size={16} strokeWidth={2.8} /> Get, {formatSize(pack.bytes)}</>}
        </span>
      </button>
    </li>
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
      <button className="tile-play" title="Click to listen, drag to your editor" onClick={() => props.onPlay(sound)}>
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

  const play = useStable((sound: Sound) => (player.playing?.path === sound.path ? player.stop() : void player.play(sound.path)));
  const drag = useStable((sound: Sound) => {
    player.stop();
    dragOut(sound).catch(onError);
  });
  const reveal = useStable((sound: Sound) => void backend.showInFolder(sound.path).catch(onError));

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
              key={pack.id ?? pack.title}
              pack={pack}
              selected={!words && pack === current}
              percent={pack.id ? s.progress[pack.id] : undefined}
              onSelect={() => { s.select(pack.title); setSearch(""); setCategory(null); }}
              onGet={() => void s.install(pack)}
            />
          ))}
          <li className="pack-slot">
            <button className="pack" data-kind="new" onClick={() => s.setMaking([])}>
              <span className="pack-label"><Plus size={26} strokeWidth={2.8} /><b>Your own pack</b><small>From sounds on your PC</small></span>
              <span className="pack-foot">Make one</span>
            </button>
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
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search all your packs" aria-label="Search all your packs" spellCheck={false} />
              {search && <button aria-label="Clear search" onClick={() => setSearch("")}><X size={16} /></button>}
            </label>
            {!words && !current.id && <button className="quiet" onClick={() => backend.pickSounds().then((p) => p && s.make(current.title, p).then((n) => n && onNote(`Added ${count(n)}.`)), onError)}><Plus size={16} /> Add sounds</button>}
            {!words && (
              <button className="quiet" title={`Remove ${current.title}`} onClick={() => void s.remove(current).then(() => onNote(`${current.title} is in the Recycle Bin. A video that still uses its sounds will miss them.`))}>
                <Trash2 size={16} /> Remove pack
              </button>
            )}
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
    </motion.main>
  );
}

/** Names a pack and fills it with sounds from this PC. */
export function PackDialog({ sounds: s, onError, onNote }: { sounds: Sounds; onError: (e: unknown) => void; onNote: (text: string) => void }) {
  const paths = s.making!;
  const last = (path: string) => path.split(/[\\/]/).pop()!;
  // A single dropped folder already has a name.
  const [name, setName] = useState(() => (paths.length === 1 && !/\.\w{2,4}$/.test(paths[0]) ? last(paths[0]) : ""));
  const [busy, setBusy] = useState(false);
  const close = () => !busy && s.setMaking(null);
  const add = (picked: string[] | string | null) => picked && s.setMaking([...new Set(paths.concat(picked))]);
  const make = async () => {
    setBusy(true);
    const made = await s.make(name, paths);
    if (made) onNote(`Your pack is ready, with ${count(made)}.`);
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
        onKeyDown={(e) => e.key === "Escape" && close()}
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <h2>Make your own pack</h2>
        <input className="pack-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of your pack" aria-label="Name of your pack" maxLength={50} autoFocus spellCheck={false} />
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
