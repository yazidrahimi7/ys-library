/*
  Plays an AV1 video in a Le Dot note on devices that can't (most iPhones).
  Cards.jsx loads this only when the device's own player gives up.
  The picture comes from src/lib/av1Player.js; nothing is converted or stored.

  The video loads when the note is on screen (big ones after a tap) and can play
  while it's still loading. Scrolling away stops the player, not the loading.
  It starts muted, and is muted again after full screen. In full screen, swiping down closes it (src/lib/useFullScreen.js).
*/
import { useEffect, useRef, useState } from "react";
import { Av1Player } from "../lib/av1Player.js";
import { VideoFile } from "../lib/videoFile.js";
import { useFullScreen } from "../lib/useFullScreen.js";
import Icon from "./Icon.jsx";

const LOAD_BY_ITSELF = 30 * 1024 * 1024;   // bytes; bigger ones wait for a tap
const HIDE_BAR_AFTER = 2500;
const STUCK_AFTER = 6;                     // seconds without a new picture: say what's going on

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Av1Video({ links, title, onProblem }) {
  const slot = useRef(null);                       // its place in the note, kept while it's full screen
  const box = useRef(null);
  const shade = useRef(null);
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
  const { full, moving, open: openFull, close: closeFull, swiped, swipeHandlers } = useFullScreen({ slot, box, picture: holder, shade, shape });
  // Leaving full screen turns the sound off again
  useEffect(() => { if (full) return () => player.current?.setMuted(true); }, [full]);
  const [attempt, setAttempt] = useState(0);       // goes up when the phone dropped the picture
  const [stuck, setStuck] = useState("");
  const [quiet, setQuiet] = useState(false);       // playing and untouched: the bar fades away

  useEffect(() => {
    const seen = new IntersectionObserver((all) => setNear(all.at(-1).isIntersecting), { rootMargin: "100px" });
    seen.observe(slot.current);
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
        // Phones take the picture away from pages in the background
        canvas.addEventListener("webglcontextlost", () => { if (!stopped) setAttempt((n) => n + 1); });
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
  }, [active, wanted, attempt]);

  // No new picture for a while? Show some numbers, so it can be found out why
  const trying = state.playing || (active && !state.ready && !big);
  useEffect(() => {
    if (!trying) return;
    let drawn = -1, seconds = 0;
    const timer = setInterval(() => {
      const made = player.current, now = made?.stats.drawn ?? 0;
      seconds = now === drawn ? seconds + 1 : 0;
      drawn = now;
      setStuck(seconds < STUCK_AFTER ? "" : `${file.current?.percent ?? 0}% loaded, ${made?.describe() ?? "not started"}`);
    }, 1000);
    return () => { clearInterval(timer); setStuck(""); };
  }, [trying]);

  // The bar fades while it plays, and comes back with a tap or the mouse
  const timer = useRef(0);
  const stir = () => {
    setQuiet(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setQuiet(true), HIDE_BAR_AFTER);
  };
  useEffect(() => { stir(); return () => clearTimeout(timer.current); }, [state.playing]);

  const { ready, playing, waiting, time, duration, muted, hasSound, soundLoading } = state;
  const toggle = () => {
    if (!ready) { tapped.current = true; setNear(true); if (big) setWanted(true); return; }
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
    <div className="av1-slot" ref={slot} style={{ "--shape": shape }}>
    <div
      ref={box}
      className={"av1" + (full ? " is-full" : "") + (moving ? " is-moving" : "") + (playing && quiet && !dragging.current ? " is-quiet" : "")}
      role="group"
      aria-label={`Video: ${title}`}
      onPointerDown={(e) => e.stopPropagation()}   // or dragging the bar would swipe the row
      onPointerMove={moving ? undefined : stir}
    >
      <div className="av1-shade" ref={shade} />
      <div className="av1-picture" ref={holder} onClick={onPicture} {...swipeHandlers} />
      {!playing && !busy && (
        <button type="button" className="av1-start" aria-label={big ? `Load video, ${big} MB` : "Play"} onClick={toggle}>
          <Icon name="play" />
        </button>
      )}
      {busy && <span className="av1-busy" role="status"><span className="spinner" aria-hidden="true" />{stuck || "Loading…"}</span>}
      {stuck && !busy && <span className="av1-busy" role="status">{stuck}</span>}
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
          <button type="button" aria-label={full ? "Close full screen" : "Full screen"} onClick={full ? closeFull : openFull}>
            <Icon name={full ? "minimize-2" : "maximize-2"} />
          </button>
        </div>
      )}
    </div>
    </div>
  );
}
