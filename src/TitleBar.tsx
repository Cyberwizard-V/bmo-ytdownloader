import { Minus, Square, X } from "lucide-react";
import { backend } from "./backend";

export type Tab = "home" | "convert" | "sounds" | "settings" | "about";
const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "convert", label: "Converter" },
  { id: "sounds", label: "Sounds" },
  { id: "settings", label: "Settings" },
  { id: "about", label: "About" },
];

export function TitleBar({ covered, tab, onTab, onNews }: { covered: boolean; tab: Tab; onTab?: (tab: Tab) => void; onNews: () => void }) {
  return (
    <header className="titlebar" inert={covered} data-tauri-drag-region>
      <span className="wordmark" data-tauri-drag-region>BMO</span>
      <nav className="navtabs">
        {onTab && TABS.map((t) => (
          <button key={t.id} aria-current={t.id === tab ? "page" : undefined} onClick={() => onTab(t.id)}>{t.label}</button>
        ))}
      </nav>
      <button className="info-button" aria-label="What's new in BMO?" title="What's new in BMO?" onClick={onNews}>?</button>
      <button className="window" aria-label="Minimize" onClick={() => backend.minimize()}><Minus size={16} strokeWidth={3} /></button>
      <button className="window" aria-label="Maximize" onClick={() => backend.toggleMaximize()}><Square size={12} strokeWidth={3.5} /></button>
      <button className="window close" aria-label="Close" onClick={() => backend.close()}><X size={16} strokeWidth={3} /></button>
    </header>
  );
}
