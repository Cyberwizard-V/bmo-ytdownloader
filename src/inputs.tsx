import { motion } from "motion/react";
import type { ReactNode } from "react";

export function Choice(props: { group: string; selected: boolean; label: string; note?: string; onSelect: () => void }) {
  return (
    <label className="choice" data-selected={props.selected || undefined}>
      <input type="radio" name={props.group} checked={props.selected} onChange={props.onSelect} />
      {props.selected && <motion.span layoutId={`${props.group}-mark`} className="mark" />}
      <span className="choice-label">{props.label}</span>
      {props.note && <span className="choice-note">{props.note}</span>}
    </label>
  );
}

export function Switch(props: { on: boolean; onChange: (on: boolean) => void; children: ReactNode; note?: ReactNode }) {
  return (
    <label className="switch">
      <span className="switch-text">
        <span>{props.children}</span>
        {props.note && <small>{props.note}</small>}
      </span>
      <input type="checkbox" role="switch" checked={props.on} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="track"><span className="knob" /></span>
    </label>
  );
}

export function Select<T extends string | number>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <select
      className="select"
      aria-label={props.label}
      value={props.value}
      onChange={(e) => props.onChange(props.options[e.target.selectedIndex].value)}
    >
      {props.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
