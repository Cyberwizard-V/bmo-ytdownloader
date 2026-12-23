import { Minus, Square, X } from "lucide-react";
import { backend } from "./backend";

export function TitleBar() {
  return (
    <header className="titlebar" data-tauri-drag-region>
      <span className="wordmark" data-tauri-drag-region>BMO</span>
      <button className="window" aria-label="Minimize" onClick={() => backend.minimize()}><Minus size={16} strokeWidth={3} /></button>
      <button className="window" aria-label="Maximize" onClick={() => backend.toggleMaximize()}><Square size={12} strokeWidth={3.5} /></button>
      <button className="window close" aria-label="Close" onClick={() => backend.close()}><X size={16} strokeWidth={3} /></button>
    </header>
  );
}
