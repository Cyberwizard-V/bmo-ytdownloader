import { motion } from "motion/react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { backend } from "./backend";
import { isChristmas } from "./Christmas";
import { AUDIO, QUALITIES, speedLabel, speedOptions } from "./formats";
import { Choice, Select, Switch } from "./inputs";
import { play, SOUNDS } from "./sound";
import { SmoothHeight } from "./smooth";
import type { Settings } from "./types";
import { playUi } from "./ui-sounds";

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="group">
      <h2>{title}</h2>
      {note && <p className="group-note">{note}</p>}
      {children}
    </section>
  );
}

export function SettingsPage(props: {
  settings: Settings;
  version: string;
  exe: string;
  onChange: (patch: Partial<Settings>) => void;
  onPickDir: () => void;
  onReport: () => void;
  onCopy: (text: string) => void;
}) {
  const [engine, setEngine] = useState<string | null>(null);
  useEffect(() => void backend.engineVersion().then(setEngine, () => {}), []);
  const { settings: s, onChange } = props;
  const hear = () => (s.sound ? play(s) : playUi("insert"));
  const claudeCode = `claude mcp add --scope user bmo -- "${props.exe}" mcp`;
  const config = JSON.stringify({ mcpServers: { bmo: { command: props.exe, args: ["mcp"] } } }, null, 2);

  return (
    <motion.main className="stage settings" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24, transition: { duration: 0.12 } }}>
      {isChristmas() && (
        <Group title="Merry Christmas!">
          <Switch on={s.christmas} onChange={(christmas) => onChange({ christmas })} note="With a hat, lights and snow. This is only here from 24 to 26 December.">Dress BMO up for Christmas</Switch>
        </Group>
      )}

      <Group title="Save folder">
        <div className="line">
          <span className="path">{s.dir}</span>
          <button className="secondary" onClick={props.onPickDir}>Change folder</button>
        </div>
        <Switch on={s.playlist_folder} onChange={(playlist_folder) => onChange({ playlist_folder })}>Put each playlist in its own folder</Switch>
      </Group>

      <Group title="Your defaults" note="Every new link starts with these. You can still change them on Home.">
        <div className="tabs" role="radiogroup" aria-label="Default type">
          <Choice group="default-kind" label="Video" selected={s.kind === "video"} onSelect={() => onChange({ kind: "video" })} />
          <Choice group="default-kind" label="Audio only" selected={s.kind === "audio"} onSelect={() => onChange({ kind: "audio" })} />
        </div>
        <div className="options" role="radiogroup" aria-label={s.kind === "video" ? "Default quality" : "Default format"}>
          {s.kind === "video"
            ? QUALITIES.map((q) => <Choice key={q.label} group="default-quality" label={q.label} selected={q.res === s.res} onSelect={() => onChange({ res: q.res })} />)
            : AUDIO.map((a) => <Choice key={a.id} group="default-quality" label={a.label} note={a.note} selected={a.id === s.audio} onSelect={() => onChange({ audio: a.id })} />)}
        </div>
        <Switch on={s.quick} onChange={(quick) => onChange({ quick })} note="Pasting a video link starts it right away. Playlists still let you pick.">Quick download</Switch>
      </Group>

      <Group title="Speed">
        <div className="line">
          <span>Speed limit for each download</span>
          <Select label="Speed limit" value={s.speed_limit} options={speedOptions(s.speed_limit).map((v) => ({ value: v, label: speedLabel(v) }))} onChange={(speed_limit) => onChange({ speed_limit })} />
        </div>
        <div className="line">
          <span>Downloads at the same time</span>
          <Select label="Downloads at the same time" value={s.parallel} options={[1, 2, 3, 4, 5].map((v) => ({ value: v, label: String(v) }))} onChange={(parallel) => onChange({ parallel })} />
        </div>
      </Group>

      <Group title="Sound">
        <div data-quiet>
          <Switch on={s.sound} onChange={(sound) => { onChange({ sound }); if (sound) play(s); else playUi("off"); }}>Play a sound when something is done</Switch>
          <SmoothHeight>
            {s.sound && (
              <div className="options" style={{ paddingTop: 14 }} role="radiogroup" aria-label="Sound">
                {SOUNDS.map((o) => <Choice key={o.id} group="sound" label={o.label} note={o.note} selected={o.id === s.sound_kind} onSelect={() => { onChange({ sound_kind: o.id }); play({ ...s, sound_kind: o.id }); }} />)}
              </div>
            )}
          </SmoothHeight>
        </div>
        <div>
          <Switch on={s.ui_sounds} onChange={(ui_sounds) => onChange({ ui_sounds })} note="Soft pops and clicks in BMO.">Sounds when you press things</Switch>
          <SmoothHeight>
            {(s.sound || s.ui_sounds) && (
              <div className="line" style={{ paddingTop: 14 }} data-quiet>
                <span>Volume</span>
                <span className="slider">
                  <input
                    type="range" min={0} max={100} step={5} aria-label="Volume" value={s.volume}
                    style={{ "--level": `${s.volume}%` } as CSSProperties}
                    onChange={(e) => onChange({ volume: Number(e.target.value) })}
                    onPointerUp={hear}
                    onKeyUp={(e) => /^(Arrow|Page|Home|End)/.test(e.key) && hear()}
                  />
                  <output>{s.volume}%</output>
                </span>
                <button className="secondary" onClick={hear}>Hear it</button>
              </div>
            )}
          </SmoothHeight>
        </div>
      </Group>

      <Group title="Claude and other agents">
        <Switch on={s.agents} onChange={(agents) => onChange({ agents })} note="They can look up links, download to any folder on this PC, and change the folder, quality and speed settings. You see everything in this window.">
          Let agents use BMO
        </Switch>
        <SmoothHeight>
          {s.agents && (
            <div className="connect">
              <p>For Claude Code, run this once in a terminal:</p>
              <code>{claudeCode}</code>
              <div className="line">
                <button className="secondary" onClick={() => props.onCopy(claudeCode)}>Copy command</button>
                <button className="secondary" onClick={() => props.onCopy(config)}>Copy config for other apps</button>
              </div>
            </div>
          )}
        </SmoothHeight>
      </Group>

      <Group title="Error log" note="BMO notes what goes wrong, only on this PC. Sending it helps to fix BMO. You see everything before you send it.">
        <div className="line">
          <span>Did something go wrong?</span>
          <button className="secondary" onClick={props.onReport}>See and send the log</button>
        </div>
      </Group>

      <Group title="BMO">
        <Switch on={s.check_updates} onChange={(check_updates) => onChange({ check_updates })}>Look for a new BMO when it starts</Switch>
        <Switch on={s.boot_animation} onChange={(boot_animation) => onChange({ boot_animation })}>Play the wake-up animation</Switch>
        <p className="group-note">Version {props.version}{engine && `. Download engine: yt-dlp ${engine}. The green button updates both.`}</p>
      </Group>
    </motion.main>
  );
}
