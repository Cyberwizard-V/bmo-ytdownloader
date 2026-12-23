import "@fontsource-variable/fredoka";
import { MotionConfig } from "motion/react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 380, damping: 34 }}>
    <App />
  </MotionConfig>,
);
