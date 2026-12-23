/** Long enough for BMO to open its eyes and smile, short enough not to be in the way. */
const SHOW_FOR = 1400;
const GLIDE = 380;

/** Hands over from the animation in index.html to the app, which is ready behind it. */
export function finishBoot(animated: boolean) {
  const boot = document.getElementById("boot");
  if (!boot || boot.dataset.ending) return;
  boot.dataset.ending = "true";
  const leave = () => {
    boot.classList.add("done");
    setTimeout(() => boot.remove(), 300);
  };
  if (!animated) return leave();
  setTimeout(() => {
    // Move the waking face onto the real one, so there is only ever one BMO.
    const from = boot.querySelector("svg")!;
    const a = from.getBoundingClientRect();
    const b = document.querySelector("#root .face")?.getBoundingClientRect();
    boot.classList.add("leaving");
    if (b && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const move = `translate(${b.x + b.width / 2 - a.x - a.width / 2}px, ${b.y + b.height / 2 - a.y - a.height / 2}px) scale(${b.width / a.width})`;
      from.animate({ transform: ["none", move] }, { duration: GLIDE, easing: "cubic-bezier(0.3, 1.3, 0.5, 1)", fill: "forwards" });
    }
    setTimeout(leave, GLIDE);
  }, Math.max(0, SHOW_FOR - performance.now()));
}
