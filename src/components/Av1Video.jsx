/*
  Plays an AV1 video in a Le Dot note on devices that can't (most iPhones).
  Cards.jsx loads this only when the device's own player gives up.
  The picture comes from src/lib/av1Player.js; nothing is converted or stored.

  The video loads when the note is on screen (big ones after a tap) and can play
  while it's still loading. Scrolling away stops the player, not the loading.
  It starts muted. In full screen, swiping down closes it.
*/
import { useEffect, useRef, useState } from "react";
import { Av1Player } from "../lib/av1Player.js";
import { VideoFile } from "../lib/videoFile.js";
import Icon from "./Icon.jsx";

const LOAD_BY_ITSELF = 30 * 1024 * 1024;   // bytes; bigger ones wait for a tap
const HIDE_BAR_AFTER = 2500;

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Av1Video({ links, title, onProblem }) {
  const box = useRef(null);
  const holder = useRef(null);
  const player = useRef(null);
  const file = useRef(null);                       // the video, kept in memory while the note is open
  const dragging = useRef(false);
  const tapped = useRef(false);                    // play was tapped before it was ready
  const [near, setNear] = useState(false);         // on screen
  const [wanted, setWanted] = useState(false);     // a big one was tapped
  const [big, setBig] = useState(0);               // its size in MB, when it waits for a tap
  const [state, setState] = useState({ ready: false, playing: false, waiting: false, time: 0, duration: 0, muted: true });
  const [shape, setShape] = useState(9 / 16);
  const [full, setFull] = useState(false);
  const [quiet, setQuiet] = useState(false);       // playing and untouched: the bar fades away

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "100px" });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);

  useEffect(() => () => file.current?.close(), []);
  const active = near || full;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    (async () => {
      try {
        if (!file.current || file.current.closed) file.current = new VideoFile(links);
        const size = await (file.current.opening ||= file.current.open(LOAD_BY_ITSELF));
        if (stopped) return;
        if (size > LOAD_BY_ITSELF && !wanted) return setBig(Math.round(size / 1024 / 1024));
        setBig(0);
        file.current.open();   // a big one still has to start
        // A new canvas each time: one that was closed can't be drawn on again
        const canvas = document.createElement("canvas");
        holder.current.replaceChildren(canvas);
        const made = new Av1Player(canvas, (s) => {
          if (stopped) return;
          if (s.error) return onProblem(s.error);
          if (made.info) setShape(made.info.width / made.info.height);
          setState({ ...s });
          if (s.ready && tapped.current) { tapped.current = false; made.play(); }
        });
        player.current = made;
        made.open(file.current);
      } catch (err) {
        if (!stopped) onProblem(err.message);
      }
    })();
    return () => {
      stopped = true;
      player.current?.close();
      player.current = null;
      setState((s) => ({ ...s, ready: false, playing: false, waiting: false, time: 0, muted: true }));
    };
  }, [active, wanted]);

  // The bar fades while it plays, and comes back with a tap or the mouse
  const timer = useRef(0);
  const stir = () => {
    setQuiet(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setQuiet(true), HIDE_BAR_AFTER);
  };
  useEffect(() => { stir(); return () => clearTimeout(timer.current); }, [state.playing]);

  // Full screen: lifted above the whole page (iPhones have no full screen for this)
  useEffect(() => {
    const el = box.current;
    if (!full) return;
    if (el.showPopover) { el.popover = "manual"; el.showPopover(); }
    const onKey = (e) => { if (e.key === "Escape") setFull(false); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (el.popover) { try { el.hidePopover(); } catch {} el.popover = null; }
    };
  }, [full]);

  // Full screen: the video follows the finger down, and closes if let go far or fast enough
  const swipe = useRef(null);
  const swiped = useRef(false);                    // that wasn't a tap
  const move = (y, animated) => {
    const el = box.current;
    el.style.transition = animated ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
    el.style.transform = y ? `translateY(${y}px)` : "";
  };
  const swipeStart = (e) => {
    swiped.current = false;
    if (full && e.isPrimary) swipe.current = { y: e.clientY, x: e.clientX, last: e.clientY, when: e.timeStamp, speed: 0, on: false };
  };
  const swipeMove = (e) => {
    const s = swipe.current;
    if (!s || !e.isPrimary) return;
    const dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.hypot(dy, e.clientX - s.x) < 10) return;
      swiped.current = true;
      if (dy < Math.abs(e.clientX - s.x)) { swipe.current = null; return; }
      s.on = true;
      s.y += 10;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const gap = e.timeStamp - s.when;
    if (gap > 0) s.speed = 0.6 * ((e.clientY - s.last) / gap) + 0.4 * s.speed;   // px per ms
    Object.assign(s, { last: e.clientY, when: e.timeStamp });
    move(Math.max(0, e.clientY - s.y));
  };
  const swipeEnd = (e) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s?.on) return;
    const dy = s.last - s.y, speed = e.timeStamp - s.when > 80 ? 0 : s.speed;
    const leave = e.type === "pointerup" && dy > 0 && speed > -0.2 && (dy > innerHeight * 0.18 || speed > 0.5);
    if (!leave) return move(0, true);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!calm) move(innerHeight, true);
    setTimeout(() => { if (box.current) { move(0); setFull(false); } }, calm ? 0 : 200);
  };

  const { ready, playing, waiting, time, duration, muted, hasSound, soundLoading } = state;
  const toggle = () => {
    if (!ready) { tapped.current = true; if (big) setWanted(true); return; }
    playing ? player.current.pause() : player.current.play();
  };
  const onPicture = () => {
    if (swiped.current) return;
    const hidden = playing && quiet;
    stir();
    if (!hidden) toggle();   // the first tap only brings the bar back
  };
  const busy = waiting || (near && !ready && !big);

  return (
    <div
      ref={box}
      className={"av1" + (full ? " is-full" : "") + (playing && quiet && !dragging.current ? " is-quiet" : "")}
      style={{ "--shape": shape }}
      role="group"
      aria-label={`Video: ${title}`}
      onPointerDown={(e) => e.stopPropagation()}   // or dragging the bar would swipe the row
      onPointerMove={stir}
    >
      <div
        className="av1-picture" ref={holder} onClick={onPicture}
        onPointerDown={swipeStart} onPointerMove={swipeMove} onPointerUp={swipeEnd} onPointerCancel={swipeEnd}
      />
      {!playing && !busy && (
        <button type="button" className="av1-start" aria-label={big ? `Load video, ${big} MB` : "Play"} onClick={toggle}>
          <Icon name="play" />
        </button>
      )}
      {busy && <span className="av1-busy" role="status"><span className="spinner" aria-hidden="true" />Loading…</span>}
      {big > 0 && <span className="av1-size">{big} MB</span>}
      {ready && hasSound && (
        <button type="button" className="av1-sound" aria-label={muted ? "Turn sound on" : "Mute"} onClick={() => { stir(); player.current.setMuted(!muted); }}>
          {soundLoading ? <span className="spinner" aria-hidden="true" /> : <Icon name={muted ? "volume-x" : "volume-2"} />}
        </button>
      )}
      {ready && (
        <div className="av1-bar" onFocus={stir}>
          <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={toggle}><Icon name={playing ? "pause" : "play"} /></button>
          <input
            type="range" min="0" max={duration || 1} step="0.01" value={Math.min(time, duration || 1)} disabled={!duration}
            aria-label="Position" aria-valuetext={`${clock(time)} of ${clock(duration)}`}
            style={{ "--done": `${(time / (duration || 1)) * 100}%` }}
            onPointerDown={() => { dragging.current = true; }}
            onPointerUp={() => { dragging.current = false; stir(); }}
            onChange={(e) => player.current.jump(Number(e.target.value))}
          />
          <time>{clock(time)}</time>
          <button type="button" aria-label={full ? "Close full screen" : "Full screen"} onClick={() => setFull(!full)}>
            <Icon name={full ? "minimize-2" : "maximize-2"} />
          </button>
        </div>
      )}
    </div>
  );
}
