import { Bell, Bomb, Cat, Clapperboard, Dog, Flame, Gamepad2, Ghost, Heart, Laugh, Mic, Music, Pizza, Rocket, Skull, Sparkles, Star, Zap } from "lucide-react";
import type { Look } from "./types";

/** What you can put on your own cartridge. The names are saved with the pack, so never rename one. */
export const ICONS: Record<string, typeof Music> = {
  music: Music, laugh: Laugh, ghost: Ghost, skull: Skull, cat: Cat, dog: Dog, gamepad: Gamepad2, clapperboard: Clapperboard, mic: Mic,
  bell: Bell, heart: Heart, star: Star, flame: Flame, rocket: Rocket, zap: Zap, sparkles: Sparkles, pizza: Pizza, bomb: Bomb,
};
export const COLORS: Record<string, string> = {
  green: "#7ed987", yellow: "#ffd23c", orange: "#ffa24d", red: "#f57488", pink: "#ff9fd0", purple: "#bfa2f5", blue: "#4fc0ec", white: "#f5fff9",
};
export const PLAIN: Look = { icon: "music", color: "green" };

/** The same for BMO's own packs. */
const OWN: Record<string, Look> = {
  memes: { icon: "laugh", color: "yellow" }, editing: { icon: "clapperboard", color: "blue" },
  games: { icon: "gamepad", color: "red" }, glorbi: { icon: "sparkles", color: "purple" },
};

export function lookOf(id: string | null, look: Look | null) {
  const { icon, color } = (id ? OWN[id] : look) ?? PLAIN;
  // The names come from a file anyone can edit, so only take our own.
  return { Icon: Object.hasOwn(ICONS, icon) ? ICONS[icon] : Music, color: Object.hasOwn(COLORS, color) ? COLORS[color] : COLORS.green };
}
