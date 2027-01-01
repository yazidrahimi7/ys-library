import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import { startHaptics } from "./lib/haptics.js";
// uiarc's shared tokens first, then the site's own styles (which win where names overlap)
import "@/components/arc/foundation.css";
import "./styles.css";

// Phones/tablets: no pinch zoom. iPhone/iPad Safari ignores
// "user-scalable=no" in the viewport tag, so stop its zoom gestures here.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
// Two fingers on the screen = a pinch: stop it (one finger still scrolls)
document.addEventListener("touchmove", (e) => {
  if (e.touches.length > 1) e.preventDefault();
}, { passive: false });

// iPhone Safari only shows pressed (:active) styles when the page listens for touches
document.addEventListener("touchstart", () => {}, { passive: true });

startHaptics();   // a small vibration on every tap (phones)

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>
);
