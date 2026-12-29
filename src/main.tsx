import "@fontsource-variable/fredoka";
import { MotionConfig } from "motion/react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { backend } from "./backend";
import "./styles.css";
import "./select.css";
import "./art.css";
import "./dpad.css";

// Bugs in this window go into the error log too.
const note = (e: unknown) => void backend.noteWindowProblem(e instanceof Error ? (e.stack ?? e.message) : String(e)).catch(() => {});
window.addEventListener("error", (e) => note(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => note(e.reason));

createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 380, damping: 34 }}>
    <App />
  </MotionConfig>,
);
