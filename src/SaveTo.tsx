import { Folder } from "lucide-react";
import type { ReactNode } from "react";

/** Says where files go, right where you start them. */
export function SaveTo({ dir, onPick, children }: { dir: string; onPick: () => void; children?: ReactNode }) {
  return (
    <div className="saveto">
      <Folder size={22} strokeWidth={2.4} />
      <span className="saveto-text">
        <small>{children ?? "Saves to"}</small>
        {/* Cut long paths at the front: the end is the part that matters. */}
        <bdo dir="rtl" title={dir}><bdi dir="ltr">{dir}</bdi></bdo>
      </span>
      <button type="button" className="pick-folder" onClick={onPick}>Change folder</button>
    </div>
  );
}
