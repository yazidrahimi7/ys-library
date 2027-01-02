// The page behind /av1-test.html: tries src/lib/av1Player.js on a real phone
import { Av1Player } from "./lib/av1Player.js";

const $ = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
let player, dragging = false, finished = false;

function open(source) {
  player?.close();
  finished = false;
  const canvas = $("screen").cloneNode();   // a closed player's canvas can't be used again
  $("screen").replaceWith(canvas);
  $("player").hidden = false;
  $("result").textContent = "Loading…";
  player = window.player = new Av1Player(canvas, show);
  player.open(source);
}

function show({ ready, playing, waiting, time, duration, error }) {
  if (error) { $("player").hidden = true; $("result").textContent = error; return; }
  $("play").textContent = waiting ? "Wait…" : playing ? "Pause" : "Play";
  $("seek").max = duration || 1;
  if (!dragging) $("seek").value = time;
  $("time").textContent = `${clock(time)} / ${clock(duration)}`;
  if (ready && duration && time >= duration && !playing) finished = true;
  if (ready) result();
}

function result() {
  const { stats: s, info } = player;
  const each = s.decoded ? s.ms / s.decoded : 0, speed = each ? 1000 / each / info.fps : 0;
  const verdict = !finished ? "Watch to the end for the result." : s.drawn < 10 ? "Result: no picture on this device." : s.waits || s.late > s.drawn * 0.1 ? "Result: it stutters on this device." : "Result: it plays smoothly on this device.";
  $("result").textContent = `${verdict}\n${info.width}×${info.height}, ${Math.round(info.fps)} pictures a second, sound: ${player.sound ? "yes" : "none"}
Speed: ${speed.toFixed(1)}× what's needed · skipped: ${s.late} of ${s.drawn + s.late} · pauses: ${s.waits}${s.fast ? "" : " · slow mode"}`;
}

$("sample").onclick = () => open("/av1/sample.mp4");
$("file").onchange = (e) => e.target.files[0] && open(e.target.files[0]);
$("play").onclick = () => (player.state.playing ? player.pause() : player.play());
$("full").onclick = () => { $("full").textContent = $("player").classList.toggle("full") ? "Close" : "Full"; };
$("seek").oninput = (e) => { dragging = true; player.jump(Number(e.target.value)); };
$("seek").onchange = () => { dragging = false; };
open("/av1/sample.mp4");
