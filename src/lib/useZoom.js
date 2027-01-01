/*
  ZOOM — for the image viewer (Lightbox.jsx).
    Phones and tablets: pinch to zoom; it stays zoomed when you let go. Drag
    with one finger to look around. Double-tap to go back to normal.
    Computers: double-click, or Ctrl + scroll / trackpad pinch. Drag to look
    around. Double-click to go back to normal.
  (A double-tap on an image that isn't zoomed zooms in on that spot.)

  `area` takes the touches and `img` moves. Returns blocksClick(): true when a
  click was really the end of a drag, or the image is zoomed, so the viewer
  shouldn't close.
*/
import { useEffect, useRef } from "react";

const MAX_ZOOM = 6;
const DOUBLE_TAP_ZOOM = 2.5;
const DOUBLE_TAP_MS = 320;
const MOVED = 8;          // px: more than this is a drag, not a tap
const PAST_EDGE = 0.35;   // how much the image follows when dragged past its edge

export function useZoom(area, img, open, itemId) {
  const api = useRef(null);

  useEffect(() => {
    const box = area.current;
    const pic = img.current;
    if (!open || !box || !pic) return;

    let now = { s: 1, x: 0, y: 0 };
    const fingers = new Map();    // pointerId → { x, y }
    let from = null;              // where the current drag or pinch started
    let tap = null, lastTap = null;
    let busyUntil = 0;

    const show = (next, settle) => {
      now = next;
      pic.classList.toggle("is-settling", Boolean(settle));
      pic.style.transform = now.s === 1 && !now.x && !now.y ? "" : `translate(${now.x}px, ${now.y}px) scale(${now.s})`;
      box.toggleAttribute("data-zoomed", now.s > 1);
    };
    // The image's middle and size when it isn't zoomed
    let rest = null;
    const measure = () => {
      let x = pic.offsetWidth / 2, y = pic.offsetHeight / 2;
      for (let el = pic; el; el = el.offsetParent) { x += el.offsetLeft; y += el.offsetTop; }
      rest = { x, y, w: pic.offsetWidth, h: pic.offsetHeight };
    };
    // How far it may move before a gap shows; if it fits the screen it's centred
    const limits = ({ s }) => {
      const side = (size, middle, screen) => (size * s <= screen ? [0, 0] : [screen - middle - (size * s) / 2, (size * s) / 2 - middle]);
      return { x: side(rest.w, rest.x, innerWidth), y: side(rest.h, rest.y, innerHeight) };
    };
    const clamp = (v, [min, max]) => Math.min(max, Math.max(min, v));
    const inside = (v) => {
      const s = clamp(v.s, [1, MAX_ZOOM]);
      if (s === 1) return { s, x: 0, y: 0 };
      const l = limits({ s });
      return { s, x: clamp(v.x, l.x), y: clamp(v.y, l.y) };
    };
    // Zoom so that what was at `was` (with view `v`) ends up at `at`
    const around = (v, s, was, at) => ({
      s,
      x: at.x - rest.x - ((was.x - rest.x - v.x) * s) / v.s,
      y: at.y - rest.y - ((was.y - rest.y - v.y) * s) / v.s,
    });

    const middle = () => {
      const [a, b] = [...fingers.values()];
      return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) || 1 } : { ...a, gap: 0 };
    };
    // A finger was added or lifted: carry on from here, without a jump
    const restart = () => { from = fingers.size ? { view: now, at: middle() } : null; };

    const onDown = (e) => {
      if (e.button || fingers.size === 2) return;
      // Grab it where it is, even while it's still settling
      if (pic.classList.contains("is-settling")) {
        const m = new DOMMatrixReadOnly(getComputedStyle(pic).transform);
        show({ s: m.a, x: m.e, y: m.f });
      }
      measure();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      tap = fingers.size === 1 ? { x: e.clientX, y: e.clientY, time: e.timeStamp, onImage: e.target === pic } : null;
      restart();
    };
    const onMove = (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > MOVED) { tap = null; restart(); }
      const at = middle();
      if (fingers.size === 2) {
        const s = clamp((from.view.s * at.gap) / from.at.gap, [0.7, MAX_ZOOM * 1.2]);
        show(around(from.view, s, from.at, at));
      } else if (now.s > 1 && !tap) {
        const l = limits(now);
        const soft = (v, [min, max]) => (v < min ? min + (v - min) * PAST_EDGE : v > max ? max + (v - max) * PAST_EDGE : v);
        show({ s: now.s, x: soft(from.view.x + at.x - from.at.x, l.x), y: soft(from.view.y + at.y - from.at.y, l.y) });
      }
    };
    const onUp = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      if (e.type === "pointerup" && tap) onTap(e);
      else {
        busyUntil = performance.now() + 400;
        lastTap = null;
        if (!fingers.size) show(inside(now), true);
      }
      tap = null;
      restart();
    };
    const onTap = (e) => {
      const at = { x: e.clientX, y: e.clientY };
      const again = lastTap && e.timeStamp - lastTap.time < DOUBLE_TAP_MS && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) < 40;
      if (!again) {
        lastTap = { ...at, time: e.timeStamp };
        if (now.s > 1) show(inside(now), true);
        return;
      }
      lastTap = null;
      if (now.s > 1) show({ s: 1, x: 0, y: 0 }, true);
      else if (tap.onImage) show(inside(around(now, DOUBLE_TAP_ZOOM, at, at)), true);
      else return;
      busyUntil = performance.now() + 400;
    };
    const onWheel = (e) => {
      e.preventDefault();
      if (fingers.size) return;
      measure();
      const at = { x: e.clientX, y: e.clientY };
      // Trackpad pinches arrive as Ctrl + scroll, in small steps
      if (e.ctrlKey) show(inside(around(now, clamp(now.s * Math.exp(-clamp(e.deltaY, [-50, 50]) / 100), [1, MAX_ZOOM]), at, at)));
      else if (now.s > 1) show(inside({ s: now.s, x: now.x - e.deltaX, y: now.y - e.deltaY }));
    };
    const onResize = () => show({ s: 1, x: 0, y: 0 });

    show(now);
    api.current = () => now.s > 1 || performance.now() < busyUntil;
    box.addEventListener("pointerdown", onDown);
    box.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("resize", onResize);
    return () => {
      api.current = null;
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("resize", onResize);
    };
  }, [area, img, open, itemId]);

  return () => Boolean(api.current?.());
}
