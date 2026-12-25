import { memo } from "react";

/** Christmas Eve and both days of Christmas, by the PC's own clock. */
export const isChristmas = (now = new Date()) => now.getMonth() === 11 && now.getDate() >= 24 && now.getDate() <= 26;

const BULBS = ["--red", "--yellow", "--blue", "--green"];
/** Spread out by the golden ratio: it looks random, but never leaves gaps. */
const scatter = (i: number, step: number) => (i * step) % 1;

/** Lights and snow over BMO's screen. BMO's hat is part of the face. */
export const Decorations = memo(function Decorations() {
  return (
    <div className="decorations" aria-hidden>
      {Array.from({ length: 34 }, (_, i) => (
        <i
          key={i}
          className="flake"
          style={{
            left: `${scatter(i + 1, 0.618) * 100}%`,
            width: 5 + scatter(i, 0.37) * 8,
            animationDuration: `${9 + scatter(i, 0.53) * 9}s`,
            animationDelay: `${-scatter(i, 0.71) * 18}s`,
          }}
        />
      ))}
      <svg className="snowpile" viewBox="0 0 800 40" preserveAspectRatio="none"><path d="M0 40V22Q60 4 130 16T280 14T430 20T580 10T720 18T800 12V40Z" /></svg>
      <div className="lights">
        {Array.from({ length: 16 }, (_, i) => (
          <svg key={i} viewBox="0 0 60 34" style={{ animationDelay: `${(i % 4) * 0.45}s` }}>
            <path d="M0 4Q30 20 60 4" />
            <rect x="26" y="9" width="8" height="6" rx="1.5" />
            <ellipse cx="30" cy="22" rx="6" ry="8" style={{ fill: `var(${BULBS[i % 4]})` }} />
          </svg>
        ))}
      </div>
    </div>
  );
});
