import { Check, Minus } from "lucide-react";
import { formatDuration } from "./format";
import { Thumb } from "./smooth";
import type { Entry } from "./types";

/** `selected` holds playlist numbers, which start at 1. */
export function PlaylistPicker(props: { entries: Entry[]; selected: Set<number>; onChange: (selected: Set<number>) => void }) {
  const { entries, selected, onChange } = props;
  const available = availableItems(entries);
  const all = selected.size === available.length;

  const toggle = (item: number) => {
    const next = new Set(selected);
    if (!next.delete(item)) next.add(item);
    onChange(next);
  };

  return (
    <div className="picker">
      <label className="pick pick-all">
        <input
          type="checkbox"
          checked={all}
          ref={(box) => { if (box) box.indeterminate = !all && selected.size > 0; }}
          onChange={() => onChange(new Set(all ? [] : available))}
        />
        <span className="box">{all ? <Check strokeWidth={4} /> : selected.size > 0 && <Minus strokeWidth={4} />}</span>
        <span className="pick-title">{selected.size} of {available.length} videos picked</span>
      </label>
      <ul>
        {entries.map((entry, index) => {
          const item = index + 1;
          return (
            <li key={item} style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}>
              <label className="pick" data-off={!entry.available || undefined}>
                <input type="checkbox" checked={selected.has(item)} disabled={!entry.available} onChange={() => toggle(item)} />
                <span className="box">{selected.has(item) && <Check strokeWidth={4} />}</span>
                <span className="cover">{entry.thumbnail && <Thumb src={entry.thumbnail} lazy />}</span>
                <span className="pick-title" title={entry.title}>{item}. {entry.available ? entry.title : "Private or deleted video"}</span>
                {entry.duration && <span className="pick-time">{formatDuration(entry.duration)}</span>}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const availableItems = (entries: Entry[]) => entries.flatMap((e, i) => (e.available ? [i + 1] : []));
