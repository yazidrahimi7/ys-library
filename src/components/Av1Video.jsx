/*
  Plays an AV1 video in a Le Dot note on devices that can't (most iPhones).
  Cards.jsx loads this only when the device's own player gives up.
  The picture comes from src/lib/av1Player.js; nothing is converted or stored.

  The file is fetched when the note is on screen (big ones after a tap), and the
  player stops when the note is scrolled away.
*/
import { useEffect, useRef, useState } from "react";
import { Av1Player } from "../lib/av1Player.js";
import Icon from "./Icon.jsx";

const LOAD_BY_ITSELF = 30 * 1024 * 1024;   // bytes; bigger ones wait for a tap
const HIDE_BAR_AFTER = 2500;

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Av1Video({ link, title, onProblem }) {
  const box = useRef(null);
  const holder = useRef(null);
  const player = useRef(null);
  const file = useRef(null);                       // the video, kept in memory while the note is open
  const size = useRef(0);
  const dragging = useRef(false);
  const [near, setNear] = useState(false);         // on screen
  const [wanted, setWanted] = useState(false);     // a big one was tapped
  const [big, setBig] = useState(0);               // its size in MB, when it waits for a tap
  const [loaded, setLoaded] = useState(0);         // download, 0 to 100
  const [state, setState] = useState({ ready: false, playing: false, waiting: false, time: 0, duration: 0 });
  const [shape, setShape] = useState(9 / 16);
  const [full, setFull] = useState(false);
  const [quiet, setQuiet] = useState(false);       // playing and untouched: the bar fades away

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "100px" });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (!near && !full) return;
    const stop = new AbortController();
    (async () => {
      try {
        if (!size.current) size.current = await sizeOf(link, stop.signal);
        if (size.current > LOAD_BY_ITSELF && !wanted) return setBig(Math.round(size.current / 1024 / 1024));
        setBig(0);
        file.current ||= await download(link, size.current, setLoaded, stop.signal);
        if (stop.signal.aborted) return;
        // A new canvas each time: one that was closed can't be drawn on again
        const canvas = document.createElement("canvas");
        holder.current.replaceChildren(canvas);
        const made = new Av1Player(canvas, (s) => {
          if (stop.signal.aborted) return;
          if (s.error) return onProblem(s.error);
          if (made.info) setShape(made.info.width / made.info.height);
          setState({ ...s });
        });
        player.current = made;
        made.open(file.current);
      } catch (err) {
        if (!stop.signal.aborted) onProblem(err.message);
      }
    })();
    return () => {
      stop.abort();
      player.current?.close();
      player.current = null;
      setState((s) => ({ ...s, ready: false, playing: false, waiting: false, time: 0 }));
    };
  }, [near || full, wanted, link]);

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

  const { ready, playing, waiting, time, duration } = state;
  const toggle = () => {
    if (big) return setWanted(true);
    if (!ready) return;
    playing ? player.current.pause() : player.current.play();
  };
  const onPicture = () => {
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
      <div className="av1-picture" ref={holder} onClick={onPicture} />
      {!playing && !busy && (
        <button type="button" className="av1-start" aria-label={big ? `Load video, ${big} MB` : "Play"} onClick={toggle}>
          <Icon name="play" />
        </button>
      )}
      {busy && <span className="av1-busy" role="status"><span className="spinner" aria-hidden="true" />{!ready && loaded < 100 ? `Loading ${loaded}%` : ""}</span>}
      {big > 0 && <span className="av1-size">{big} MB</span>}
      {ready && (
        <div className="av1-bar" onFocus={stir}>
          <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={toggle}><Icon name={playing ? "pause" : "play"} /></button>
          <input
            type="range" min="0" max={duration || 1} step="0.01" value={time}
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

async function sizeOf(link, signal) {
  const res = await fetch(link, { headers: { Range: "bytes=0-1" }, signal });
  const size = Number(res.headers.get("content-range")?.split("/")[1]);
  if (res.status !== 206 || !size) throw new Error(`The video can't load right now (error ${res.status}). Reload the page to try again.`);
  return size;
}

// The whole file, once: asking for it in pieces would cost far more requests
async function download(link, size, onProgress, signal) {
  const res = await fetch(link, { signal });
  if (!res.ok) throw new Error(`The video can't load right now (error ${res.status}). Reload the page to try again.`);
  const parts = [], reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(Math.min(100, Math.floor((got / size) * 100)));
  }
  if (got < size) throw new Error("The video didn't load completely. Reload the page to try again.");
  return new Blob(parts, { type: "video/mp4" });
}
