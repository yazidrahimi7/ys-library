/*
  Plays an AV1 video on devices that can't (most iPhones): the picture is
  decoded by the page (public/av1/worker.js) and drawn on a canvas.
  It starts as soon as the first part has arrived (src/lib/videoFile.js), muted.
  With the sound on, the device plays the sound and the picture follows it.
  The file is only read: nothing is converted or saved.
*/
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, CustomSource, EncodedPacketSink, Input, Mp4OutputFormat, Output } from "mediabunny";

const AHEAD = 10;            // pictures decoded before they're needed
const TOO_LATE = 0.4;        // seconds behind before it waits
const BUFFER = 2;            // seconds to have downloaded before (re)starting…
const FAST_BUFFER = 0.3;     // …or this, when it downloads faster than it plays

// A moment of silence: played in the tap, so the phone allows the real sound later
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

export class Av1Player {
  // onChange is called when something to show changes (see `state`)
  constructor(canvas, onChange = () => {}) {
    this.canvas = canvas;
    this.onChange = onChange;
    this.state = { ready: false, playing: false, waiting: false, time: 0, duration: 0, error: "", muted: true, hasSound: false, soundLoading: false };
    this.stats = { decoded: 0, drawn: 0, late: 0, ms: 0, slowest: 0, waits: 0, empty: 0, fast: false };
    this.frames = [];        // decoded, not drawn yet
    this.asked = 0;          // sent to the decoder, not back yet
    this.run = 0;            // goes up with every jump: older pictures are ignored
    this.clock = { at: 0, since: 0 };
    this.master = null;      // the sound, while the picture follows it
  }

  set(change) { if (this.closed) return; Object.assign(this.state, change); this.onChange(this.state); }

  // file: an opened VideoFile
  async open(file) {
    try {
      this.file = file;
      this.input = new Input({ source: new CustomSource({ getSize: () => file.size, read: (start, end) => file.read(start, end), handleUnhandledError: () => {} }), formats: ALL_FORMATS });
      const track = await this.input.getPrimaryVideoTrack();
      if (track?.codec !== "av1") throw new Error(`This isn't an AV1 video (${track?.codec || "no picture"}).`);
      // "av01.0.04M.08": the decoder here only knows profile 0 with 8-bit colour
      const [, profile, , bits] = ((await track.getCodecParameterString()) || "").split(".");
      if (Number(profile) || (bits && bits !== "08")) throw new Error("This device can't play this kind of video (AV1 with 10-bit colour).");
      this.info = { width: track.displayWidth, height: track.displayHeight };
      const { matrix, fullRange } = await track.getColorSpace();
      this.painter = new Painter(this.canvas, matrix, fullRange);
      this.packets = new EncodedPacketSink(track);
      this.header = file.av1Header();
      const hasSound = !!(await this.input.getPrimaryAudioTrack());
      // MP4s that come in pieces don't say how long they are (or get it wrong):
      // 0 means not known yet, until the whole file is here
      const duration = (!file.inPieces() && (await this.input.getDurationFromMetadata())) || 0;
      if (this.closed) return;
      await new Promise((done, fail) => {
        this.worker = new Worker(`/av1/worker.js?${track.codedWidth}x${track.codedHeight}`);
        // Once it's running, `fail` does nothing: then it has to be shown here
        const broke = (err) => { fail(err); if (this.state.ready) this.set({ error: err.message }); };
        this.worker.onerror = (e) => broke(new Error(`The AV1 decoder stopped (${e.message || "couldn't start"}).`));
        this.worker.onmessage = ({ data }) => {
          if (data.type === "ready") { this.stats.fast = data.fast; done(); }
          else if (data.type === "error") broke(new Error(`The AV1 decoder stopped (${data.message}).`));
          else if (!this.closed) this.onFrame(data);
        };
      });
      if (this.closed) return;
      if (hasSound) this.openSound();
      this.set({ ready: true, duration, hasSound });
      const tick = () => { this.tick(); this.raf = requestAnimationFrame(tick); };
      tick();
      await this.jump(0);
      if (!duration) {
        await file.whenComplete();
        this.set({ duration: await this.input.computeDuration() });
      }
    } catch (err) {
      if (this.closed) return;
      console.error(err);
      this.set({ error: err.message || "This video can't be opened." });
    }
  }

  // The sound alone, taken out of the file unchanged, in memory, once it's all here
  async openSound() {
    this.sound = new Audio();
    try {
      await this.file.whenComplete();
      if (this.closed) return;
      const input = new Input({ source: new BlobSource(new Blob([this.file.bytes])), formats: ALL_FORMATS });
      const target = new BufferTarget();
      const conversion = await Conversion.init({
        input, output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }),
        video: { discard: true }, showWarnings: false,
      });
      if (!conversion.isValid) throw new Error("Unknown kind of sound");
      await conversion.execute();
      input.dispose?.();
      if (this.closed) return;
      this.soundUrl = URL.createObjectURL(new Blob([target.buffer], { type: "audio/mp4" }));
      this.sound.pause();
      this.sound.src = this.soundUrl;
      this.sound.preload = "auto";
      this.soundReady = true;
      this.set({ soundLoading: false });
      if (this.state.playing && !this.state.waiting) this.startSound();
    } catch (err) {
      console.warn("No sound:", err);
      this.set({ hasSound: false, soundLoading: false, muted: true });
    }
  }

  get now() {
    if (this.master) return this.master.currentTime;
    return this.clock.since ? this.clock.at + (performance.now() - this.clock.since) / 1000 : this.clock.at;
  }

  // Call this from a tap: phones only allow sound then
  setMuted(muted) {
    this.set({ muted, soundLoading: !muted && !this.soundReady });
    if (muted) return this.stopSound();
    if (this.soundReady) { if (this.state.playing && !this.state.waiting) this.startSound(); }
    else { this.sound.src = SILENCE; this.sound.play().catch(() => {}); }
  }
  async startSound() {
    if (this.state.muted || !this.soundReady || this.master) return;
    const { sound } = this, turn = (this.soundTurn = (this.soundTurn || 0) + 1);
    if (this.now >= (sound.duration || Infinity)) return;    // it ends before the picture
    sound.currentTime = this.now;
    try { await sound.play(); } catch (err) {
      if (err.name !== "AbortError" && turn === this.soundTurn) this.set({ muted: true });
      return;
    }
    if (turn !== this.soundTurn) return;
    if (Math.abs(sound.currentTime - this.now) > 0.15) sound.currentTime = this.now;
    this.master = sound;
  }
  stopSound() {
    const at = this.now;
    this.soundTurn = (this.soundTurn || 0) + 1;
    if (this.master) { this.master = null; this.clock = { at, since: this.clock.since && performance.now() }; }
    if (this.soundReady) this.sound.pause();
  }

  play() {
    if (!this.state.ready || this.state.playing) return;
    if (this.finished) this.jump(0);
    this.set({ playing: true, waiting: !this.enough() });
    if (!this.state.waiting) this.runClock(true);
  }
  pause() { this.runClock(false); this.set({ playing: false, waiting: false }); }
  runClock(on) {
    if (!on) this.stopSound();
    this.clock = { at: this.now, since: on ? performance.now() : 0 };
    if (on) this.startSound();
  }
  // Enough to play on without stopping again right away?
  enough() {
    if (this.ended && !this.asked) return true;
    const { file } = this, { duration } = this.state;
    const rate = duration ? file.size / duration : Math.min(200_000, file.size / 2);   // bytes a second; a guess if not known
    const seconds = file.speed > rate * 1.25 ? FAST_BUFFER : BUFFER;
    return this.frames.length >= AHEAD / 2 && (file.complete || file.ahead >= Math.min(rate * seconds, file.size - file.readAt));
  }

  async jump(time) {
    const run = ++this.run;
    this.stopSound();
    this.frames = [];
    this.asked = 0;
    this.from = time;        // pictures before this are only decoded, not shown
    this.fresh = true;       // draw the first one even when paused
    this.ended = false;
    this.finished = false;
    this.next = null;
    this.clock = { at: time, since: 0 };
    this.set({ time, waiting: this.state.playing });
    try {
      const key = (await this.packets.getKeyPacket(time)) || (await this.packets.getFirstPacket());
      if (run !== this.run) return;
      this.next = key;
      this.feed();
    } catch (err) { this.onLoadError(err); }
  }
  onLoadError(err) { if (!this.closed) this.set({ error: err.message }); }

  // Keeps the decoder a few pictures ahead
  async feed() {
    const { run } = this;
    if (this.feeding === run) return;
    this.feeding = run;
    try {
      while (run === this.run && this.next && this.frames.length + this.asked < AHEAD) {
        const { next } = this;
        const data = this.withHeader(next).buffer;
        this.asked++;
        this.worker.postMessage({ run, time: next.timestamp, data }, [data]);
        const after = await this.packets.getNextPacket(next);
        if (run === this.run) { this.next = after; this.ended = !after; }
      }
    } catch (err) { if (run === this.run) this.onLoadError(err); }
    if (this.feeding === run) this.feeding = null;
  }

  // The decoder can't start without the "sequence header". It's usually in the
  // first picture, but some files only have it at the top of the file.
  withHeader({ type, data }) {
    if (type !== "key" || !this.header || hasHeader(data)) return data.slice();
    const both = new Uint8Array(this.header.length + data.length);
    both.set(this.header);
    both.set(data, this.header.length);
    return both;
  }
  describe() {
    const { decoded, empty, drawn } = this.stats;
    return `${drawn} shown, ${decoded - empty} of ${decoded} decoded, ${this.frames.length} waiting${this.fresh ? ", new" : ""}${this.ended ? ", ended" : ""}`;
  }

  onFrame({ run, time, ms, picture }) {
    this.stats.decoded++;
    this.stats.ms += ms;
    this.stats.slowest = Math.max(this.stats.slowest, ms);
    if (run !== this.run) return;
    this.asked--;
    if (!picture) this.stats.empty++;
    if (picture && time >= this.from - 0.05) this.frames.push({ time, picture });
    this.feed();
  }

  tick() {
    if (this.master?.ended) this.stopSound();             // the picture goes on by itself
    const { playing, waiting, duration } = this.state;
    const now = this.now;
    let show = null;
    while (this.frames.length && (this.fresh || (!waiting && this.frames[0].time <= now + 0.005))) {
      if (show) this.stats.late++;
      show = this.frames.shift();
      if (this.fresh) { this.fresh = false; break; }
    }
    if (show) {
      this.painter.draw(show.picture);
      this.stats.drawn++;
      this.last = show.time;
      this.feed();
    }
    if (this.fresh && this.ended && !this.asked && !this.frames.length && this.stats.empty === this.stats.decoded) {
      return this.set({ error: `This device can't play this video (none of its ${this.stats.decoded} AV1 pictures could be read).` });
    }
    if (waiting) {
      if (!this.fresh && this.enough()) { this.set({ waiting: false }); this.runClock(true); }
      return;
    }
    if (!playing) return;
    const over = duration ? now >= duration - 0.02 : this.ended && !this.asked && !this.frames.length;
    if (!this.fresh && over) { this.pause(); this.finished = true; return this.set({ time: duration || now }); }
    if (!this.frames.length && !(this.ended && !this.asked) && now - this.last > TOO_LATE) {
      this.stats.waits++;
      this.runClock(false);
      return this.set({ waiting: true });
    }
    if (Math.abs(now - this.state.time) > 0.1) this.set({ time: now });
  }

  close() {
    this.closed = true;
    cancelAnimationFrame(this.raf);
    this.run++;
    this.sound?.pause();
    if (this.soundUrl) URL.revokeObjectURL(this.soundUrl);
    this.worker?.terminate();
    this.input?.dispose?.();
  }
}

// Does this AV1 data hold a sequence header (part type 1)?
function hasHeader(data) {
  for (let at = 0; at < data.length; ) {
    const type = (data[at] >> 3) & 15, extra = (data[at] >> 2) & 1, sized = (data[at] >> 1) & 1;
    if (type === 1) return true;
    if (!sized) return false;
    let size = 0, shift = 0, byte;
    at += 1 + extra;
    do { byte = data[at++]; size |= (byte & 127) << shift; shift += 7; } while (byte & 128);
    at += size;
  }
  return false;
}

// Draws the decoder's pictures (brightness + two colour planes) with WebGL
class Painter {
  constructor(canvas, matrix, fullRange) {
    const gl = (this.gl = canvas.getContext("webgl", { alpha: false, preserveDrawingBuffer: true }));
    if (!gl) throw new Error("This browser can't draw the video (no WebGL).");
    this.canvas = canvas;
    // How strongly red and blue count: HD colours unless the file says SD
    const [kr, kb] = matrix === "bt470bg" || matrix === "smpte170m" ? [0.299, 0.114] : [0.2126, 0.0722];
    const kg = 1 - kr - kb, [low, ys, cs] = fullRange ? [0, 1, 1] : [16 / 255, 255 / 219, 255 / 224];
    const n = (v) => v.toFixed(6);
    const shader = (type, code) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
      gl.attachShader(program, s);
    };
    const program = gl.createProgram();
    shader(gl.VERTEX_SHADER, "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);}");
    shader(gl.FRAGMENT_SHADER, `precision highp float;varying vec2 v;uniform sampler2D a,b,c;uniform vec2 s,t;
void main(){float y=(texture2D(a,v*s).r-${n(low)})*${n(ys)},u=(texture2D(b,v*t).r-.501961)*${n(cs)},w=(texture2D(c,v*t).r-.501961)*${n(cs)};
gl_FragColor=vec4(y+${n(2 - 2 * kr)}*w,y-${n((2 * kb * (1 - kb)) / kg)}*u-${n((2 * kr * (1 - kr)) / kg)}*w,y+${n(2 - 2 * kb)}*u,1.);}`);
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(program, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    ["a", "b", "c"].forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.uniform1i(gl.getUniformLocation(program, name), i);
    });
    this.lumaSize = gl.getUniformLocation(program, "s");
    this.chromaSize = gl.getUniformLocation(program, "t");
  }

  draw({ chromaWidth, displayWidth: w, displayHeight: h, planes, height, chromaHeight }) {
    const { gl, canvas } = this;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    planes.forEach(({ bytes, stride }, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, stride, i ? chromaHeight : height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
    });
    gl.uniform2f(this.lumaSize, w / planes[0].stride, h / height);
    gl.uniform2f(this.chromaSize, (chromaWidth * (w / (w + (w % 2)))) / planes[1].stride, h / height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
