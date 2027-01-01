/*
  DRAWER — the sidebar on tablets and phones. It follows your finger 1:1,
  keeps the speed you let go with, and can be caught mid-slide.
  On desktop (1200px and up) the sidebar is always visible and this does nothing.
*/
import { useEffect, useRef } from "react";
import { animate } from "motion/react";

const SMALL = "(max-width: 1199px)";
const CALM = "(prefers-reduced-motion: reduce)";
const START_AFTER = 10;                 // px of sideways travel before it counts as a drag
const CLOSE_AT = 0.4;                   // let go past this part of its width and it closes
const SPRING = { type: "spring", bounce: 0, visualDuration: 0.3 };

// Where a flick would come to rest (Apple's scroll deceleration), in px
const project = (velocity, rate = 0.99) => ((velocity / 1000) * rate) / (1 - rate);
// Past the edge it still follows, but less and less
const rubberband = (over, size) => (over * size * 0.55) / (size + 0.55 * Math.abs(over));

export function useDrawer({ open, onClose, panel, backdrop }) {
  const openRef = useRef(open);
  openRef.current = open;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const api = useRef(null);

  useEffect(() => {
    const el = panel.current;
    const shade = backdrop.current;
    const small = window.matchMedia(SMALL);
    const calm = window.matchMedia(CALM);
    let x = 0;                          // 0 = open, -width = closed
    let running = null;
    let heading = openRef.current;      // where the current slide is going
    let drag = null;
    let speed = 0;                      // release speed, handed to the next spring
    let size = 0;                       // the drawer's width, measured once (not on every frame)
    const width = () => size || (size = el.offsetWidth);

    const paint = (value) => {
      x = value;
      el.style.transform = `translate3d(${x}px, 0, 0)`;
      shade.style.opacity = Math.max(0, Math.min(1, 1 + x / width()));
    };
    const freeze = (on) => document.documentElement.classList.toggle("drawer-open", on);
    const stop = () => { running?.stop(); running = null; };
    const settle = () => {
      if (!small.matches) return;
      stop();
      const isOpen = openRef.current;
      heading = isOpen;
      const target = isOpen ? 0 : -width() - 1;
      const velocity = speed;
      speed = 0;
      el.style.visibility = "visible";
      // The page behind is frozen only once the slide is over: doing it at the
      // start makes the browser lay out the page mid-slide, which stutters
      const done = () => { running = null; freeze(isOpen); if (!isOpen) el.style.visibility = "hidden"; };
      if (calm.matches) {               // reduced motion: fade instead of slide
        if (isOpen) paint(0);
        running = animate(isOpen ? 0 : 1, isOpen ? 1 : 0, {
          duration: 0.15,
          onUpdate: (v) => { el.style.opacity = v; shade.style.opacity = v; },
          onComplete: () => { if (!isOpen) { paint(target); el.style.opacity = ""; } done(); },
        });
        return;
      }
      running = animate(x, target, { ...SPRING, velocity, onUpdate: paint, onComplete: done });
    };

    // Desktop: remove everything set here. Small screens: jump to the right place.
    const layout = () => {
      stop();
      drag = null;
      size = 0;
      freeze(small.matches && openRef.current);
      el.style.opacity = "";
      if (!small.matches) {
        el.style.transform = el.style.visibility = shade.style.opacity = "";
        return;
      }
      paint(openRef.current ? 0 : -width() - 1);
      el.style.visibility = openRef.current ? "visible" : "hidden";
    };

    // Only when the width changes: phones also "resize" as the address bar hides
    let lastWidth = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      layout();
    };

    const onDown = (e) => {
      if (!small.matches || !openRef.current || drag || (e.pointerType === "mouse" && e.button !== 0)) return;
      const caught = Boolean(running) && !calm.matches;
      if (caught) stop();               // grabbed mid-slide: hold it where it is
      drag = { id: e.pointerId, target: e.currentTarget, x0: e.clientX, y0: e.clientY, from: x, active: false, caught, samples: [[e.timeStamp, e.clientX]] };
    };
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x0;
      if (!drag.active) {
        const dy = Math.abs(e.clientY - drag.y0);
        if (dy > START_AFTER && dy > Math.abs(dx)) return end(false);   // scrolling the menu
        if (Math.abs(dx) < START_AFTER) return;
        drag.active = true;
        // Take hold from here. Phones report the first move late (often 15-30px
        // along), so counting from where the finger landed made it jump.
        drag.x0 = e.clientX;
        drag.target.setPointerCapture(e.pointerId);
      }
      drag.samples.push([e.timeStamp, e.clientX]);
      while (drag.samples.length > 2 && e.timeStamp - drag.samples[0][0] > 80) drag.samples.shift();
      const next = drag.from + e.clientX - drag.x0;
      paint(next > 0 ? rubberband(next, width()) : next);
    };
    function end(released, e) {
      const { active, caught, samples } = drag;
      drag = null;
      if (!active) { if (caught) settle(); return; }
      // The click that follows a drag isn't a tap on a menu item
      const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
      const [first, last] = [samples[0], samples[samples.length - 1]];
      const still = !e || e.timeStamp - last[0] > 80;   // paused before letting go
      speed = released && !still && last[0] > first[0] ? ((last[1] - first[1]) / (last[0] - first[0])) * 1000 : 0;
      if (released && x + project(speed) < -width() * CLOSE_AT) {
        openRef.current = false;
        settle();                       // slide on right away...
        closeRef.current();             // ...then tell the page
      } else settle();
    }
    const onUp = (e) => { if (drag && e.pointerId === drag.id) end(true, e); };
    const onCancel = (e) => { if (drag && e.pointerId === drag.id) end(false); };
    const onKey = (e) => { if (e.key === "Escape" && small.matches && openRef.current && !document.querySelector("dialog[open]")) closeRef.current(); };

    layout();
    // Already sliding there (let go of a drag)? Leave that slide alone
    const goTo = () => { if (!running || heading !== openRef.current) settle(); };
    api.current = { settle: goTo };
    small.addEventListener("change", layout);
    window.addEventListener("resize", onResize);
    document.addEventListener("keydown", onKey);
    for (const node of [el, shade]) {
      node.addEventListener("pointerdown", onDown);
      node.addEventListener("pointermove", onMove);
      node.addEventListener("pointerup", onUp);
      node.addEventListener("pointercancel", onCancel);
    }
    return () => {
      stop();
      freeze(false);
      small.removeEventListener("change", layout);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("keydown", onKey);
      for (const node of [el, shade]) {
        node.removeEventListener("pointerdown", onDown);
        node.removeEventListener("pointermove", onMove);
        node.removeEventListener("pointerup", onUp);
        node.removeEventListener("pointercancel", onCancel);
      }
    };
  }, [panel, backdrop]);

  // The menu button, ✕, a tap outside or picking a page: slide from wherever it is
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    api.current?.settle();
  }, [open]);
}
