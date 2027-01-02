/*
  Full screen for the AV1 player, moving like a photo viewer:
  - opening: the picture grows out of its place in the note
  - swiping down: it follows the finger, shrinking a little while the dark fades
  - letting go far or fast enough: it flies back into its place, keeping the
    finger's speed; otherwise it springs back. Both can be caught half-way.
  Only `transform` and `opacity` move, run by the browser itself. With "reduce motion" on, it fades instead.

  slot: the place in the note. box: what's lifted. picture, shade: inside the box.
*/
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

const OPEN = 22, CLOSE = 27, BACK = 24;       // how stiff the springs are: about 0.35, 0.3 and 0.3 s, no bounce
const FLICK = 110;                            // px a second towards the way out is enough
const FAR = 0.18;                             // or this much of the screen
const STILL = 80;                             // ms without moving: the finger had stopped
const START = 10;                             // px before it counts as a swipe

const place = ({ x, y, scale }) => `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
const REST = { x: 0, y: 0, scale: 1, shade: 1 };
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useFullScreen({ slot, box, picture, shade, shape }) {
  const [full, setFull] = useState(false);
  const [moving, setMoving] = useState(false);   // the buttons are hidden meanwhile
  const at = useRef({ ...REST });                // where the picture is right now
  const running = useRef(null);
  const leaving = useRef(false);
  const swipe = useRef(null);
  const swiped = useRef(false);                  // the last press was a swipe, not a tap
  const grow = useRef(false);                    // opened with a tap: show it growing

  const draw = () => {
    const { x, y, scale, shade: dark } = at.current;
    if (picture.current) picture.current.style.transform = scale === 1 && !x && !y ? "" : place(at.current);
    if (shade.current) shade.current.style.opacity = dark;
  };
  // Stops where it is on the screen right now
  const stop = () => {
    const now = running.current;
    if (!now) return;
    running.current = null;
    now.moves[0].onfinish = null;
    at.current = now.where(now.moves[0].currentTime || 0);
    draw();
    now.moves.forEach((m) => m.cancel());
  };
  // A spring from where it is now, at the speed it has. It's worked out up front
  // and handed to the browser, so it stays smooth while the video is being decoded.
  const go = (to, stiff, speed = 0, then) => {
    stop();
    const from = { ...at.current };
    const spring = (key, v, t) => to[key] + ((from[key] - to[key]) + (v + stiff * (from[key] - to[key])) * t) * Math.exp(-stiff * t);
    const where = (ms) => {
      const t = ms / 1000;
      return { x: spring("x", 0, t), y: spring("y", speed, t), scale: spring("scale", 0, t), shade: Math.min(1, Math.max(0, spring("shade", 0, t))) };
    };
    let ms = 120;
    const near = (p) => Math.abs(p.x - to.x) < 0.7 && Math.abs(p.y - to.y) < 0.7 && Math.abs(p.scale - to.scale) < 0.002;
    while (ms < 500 && !near(where(ms))) ms += 20;
    const steps = Math.ceil(ms / 12), points = Array.from({ length: steps + 1 }, (_, i) => (i === steps ? to : where((ms * i) / steps)));
    const timing = { duration: ms, easing: "linear", fill: "forwards" };
    const moves = [
      picture.current.animate(points.map((p) => ({ transform: place(p) })), timing),
      shade.current.animate(points.map((p) => ({ opacity: p.shade })), timing),
    ];
    const done = () => { running.current = null; Object.assign(at.current, to); then?.(); draw(); moves.forEach((m) => m.cancel()); };
    moves[0].onfinish = done;
    running.current = { moves, where: (t) => (t >= ms ? { ...to } : where(t)) };
  };
  // Where the picture must go to cover its place in the note
  const home = () => {
    const place = slot.current.getBoundingClientRect(), all = box.current.getBoundingClientRect();
    const width = Math.min(all.width, all.height * shape);
    return {
      x: place.left + place.width / 2 - (all.left + all.width / 2),
      y: place.top + place.height / 2 - (all.top + all.height / 2),
      scale: place.width / width, shade: 0,
    };
  };

  // All in one go: the picture is back in the note in the same frame as it stops
  // being lifted. Otherwise it's full size again for a moment, which flickers.
  const finish = () => {
    stop();
    leaving.current = false;
    swipe.current = null;
    flushSync(() => { setMoving(false); setFull(false); });
    at.current = { ...REST };
    draw();
  };
  const open = () => { grow.current = true; setFull(true); };
  const close = (speed = 0) => {
    if (leaving.current) return;
    leaving.current = true;
    setMoving(true);
    if (!calm()) return go(home(), CLOSE, speed, finish);
    box.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease" }).finished.then(finish, finish);
  };

  // Lifted above the whole page (iPhones have no real full screen for this)
  useLayoutEffect(() => {
    const el = box.current;
    if (!full) return;
    if (el.showPopover) { el.popover = "manual"; el.showPopover(); }
    if (grow.current) {
      if (calm()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease" });
      else { at.current = home(); draw(); setMoving(true); go(REST, OPEN, 0, () => setMoving(false)); }
    }
    grow.current = false;
    // Keys close it at once, without moving
    const onKey = (e) => { if (e.key === "Escape") finish(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      stop();
      if (el.popover) { try { el.hidePopover(); } catch { /* already gone */ } el.popover = null; }
    };
  }, [full]);

  const onPointerDown = (e) => {
    if (swipe.current) return;                  // a second finger changes nothing
    swiped.current = false;
    if (!full || e.button) return;
    // Caught while moving: it's held right away, from where it is
    const caught = !!running.current;
    if (caught) { stop(); leaving.current = false; swiped.current = true; e.currentTarget.setPointerCapture(e.pointerId); }
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: { ...at.current }, on: caught, past: [[e.timeStamp, e.clientY]] };
  };
  const onPointerMove = (e) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    let down = e.clientY - s.y;
    if (!s.on) {
      const side = e.clientX - s.x;
      if (Math.hypot(down, side) < START) return;
      swiped.current = true;
      if (Math.abs(side) > Math.abs(down)) { s.on = null; return; }
      if (s.on === null) return;
      s.on = true;
      s.y += Math.sign(down) * START;            // no jump when it starts
      down = e.clientY - s.y;
      setMoving(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    s.past.push([e.timeStamp, e.clientY]);
    while (s.past.length > 2 && e.timeStamp - s.past[0][0] > 100) s.past.shift();
    const raw = s.from.y + down, tall = innerHeight;
    const y = raw >= 0 ? raw : (raw * tall * 0.55) / (tall + 0.55 * -raw) * 0.5;   // upwards it resists
    const part = Math.min(1, Math.max(0, y) / tall);
    // Caught half-way it may be smaller or to the side already: that stays
    at.current = {
      x: s.from.x, y,
      scale: Math.min(s.from.scale, s.from.scale * (1 - 0.25 * Math.max(0, part - Math.max(0, s.from.y) / tall))),
      shade: Math.min(1, Math.max(0, s.from.shade - 1.4 * (part - Math.max(0, s.from.y) / tall))),
    };
    draw();
  };
  const onPointerUp = (e) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    swipe.current = null;
    if (!s.on) return;
    const [t0, y0] = s.past[0], [t1, y1] = s.past.at(-1);
    const speed = e.timeStamp - t1 > STILL || t1 === t0 ? 0 : ((y1 - y0) / (t1 - t0)) * 1000;
    const out = e.type === "pointerup" && at.current.y > 0 && speed > -FLICK && (speed > FLICK || at.current.y > innerHeight * FAR);
    if (out) close(speed);
    else go(REST, BACK, speed, () => setMoving(false));
  };

  return { full, moving, open, close: () => close(0), swiped, swipeHandlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}
