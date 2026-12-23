import { AUDIO, outputOf, QUALITIES, speedLabel, speedOptions, type Choice } from "./formats";
import { Select, Switch } from "./inputs";

const FORMATS = [
  ...QUALITIES.map((q) => ({ value: `video:${q.res ?? "best"}`, label: q.res === null ? "Best video" : `${q.label} video`, patch: { kind: "video", res: q.res } as Partial<Choice> })),
  ...AUDIO.map((a) => ({ value: `audio:${a.id}`, label: `${a.label} audio`, patch: { kind: "audio", audio: a.id } as Partial<Choice> })),
];

/** Starts from the defaults in Settings; changes here last until BMO closes. */
export function QuickBar({ now, onChange }: { now: Choice; onChange: (patch: Partial<Choice>) => void }) {
  const output = outputOf(now);
  const value = output.kind === "audio" ? `audio:${output.format}` : `video:${output.res ?? "best"}`;
  const formats = FORMATS.some((f) => f.value === value)
    ? FORMATS
    : [{ value, label: `${now.res}p video`, patch: {} }, ...FORMATS];
  return (
    <div className="quickbar">
      <Switch on={now.quick} onChange={(quick) => onChange({ quick })}>Quick download</Switch>
      <Select label="Format" value={value} options={formats} onChange={(v) => onChange(formats.find((f) => f.value === v)!.patch)} />
      <Select
        label="Speed"
        value={now.speed_limit}
        options={speedOptions(now.speed_limit).map((s) => ({ value: s, label: speedLabel(s) }))}
        onChange={(speed_limit) => onChange({ speed_limit })}
      />
    </div>
  );
}
