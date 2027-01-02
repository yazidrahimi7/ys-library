/*
  Plays an AV1 video on devices that can't (most iPhones): the picture is
  decoded by the page (public/av1/worker.js) and drawn on a canvas. The sound
  is played by the device itself, and the picture follows it.
  The file is only read: nothing is converted or saved.
*/
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, EncodedPacketSink, Input, Mp4OutputFormat, Output, UrlSource } from "mediabunny";

const AHEAD = 10;            // pictures decoded before they're needed
const TOO_LATE = 0.4;        // seconds behind the sound before it waits

export class Av1Player {
  // onChange is called when something to show changes (see `state`)
  constructor(canvas, onChange = () => {}) {
    this.canvas = canvas;
    this.onChange = onChange;
    this.state = { ready: false, playing: false, waiting: false, time: 0, duration: 0, error: "" };
    this.stats = { decoded: 0, drawn: 0, late: 0, ms: 0, slowest: 0, waits: 0, fast: false };
    this.frames = [];        // decoded, not drawn yet
    this.asked = 0;          // sent to the decoder, not back yet
    this.run = 0;            // goes up with every jump: older pictures are ignored
    this.clock = { at: 0, since: 0 };   // used when there's no sound
  }

  set(change) { if (this.closed) return; Object.assign(this.state, change); this.onChange(this.state); }

  async open(source) {
    try {
      this.input = new Input({ source: source instanceof Blob ? new BlobSource(source) : new UrlSource(source), formats: ALL_FORMATS });
      const track = await this.input.getPrimaryVideoTrack();
      if (track?.codec !== "av1") throw new Error(`This isn't an AV1 video (${track?.codec || "no picture"}).`);
      // "av01.0.04M.08": the decoder here only knows profile 0 with 8-bit colour
      const [, profile, , bits] = ((await track.getCodecParameterString()) || "").split(".");
      if (Number(profile) || (bits && bits !== "08")) throw new Error("This device can't play this kind of video (AV1 with 10-bit colour).");
      this.info = { width: track.displayWidth, height: track.displayHeight, fps: (await track.computePacketStats(100)).averagePacketRate };
      const { matrix, fullRange } = await track.getColorSpace();
      this.painter = new Painter(this.canvas, matrix, fullRange);
      this.packets = new EncodedPacketSink(track);
      await this.openSound();
      await new Promise((done, fail) => {
        this.worker = new Worker(`/av1/worker.js?${track.codedWidth}x${track.codedHeight}`);
        this.worker.onerror = () => fail(new Error("The AV1 decoder couldn't start."));
        this.worker.onmessage = ({ data }) => {
          if (data.type === "ready") { this.stats.fast = data.fast; done(); }
          else if (data.type === "error") fail(new Error(data.message));
          else if (!this.closed) this.onFrame(data);
        };
      });
      this.set({ ready: true, duration: await this.input.computeDuration() });
      await this.jump(0);
      if (this.closed) return this.close();   // closed while it was opening
      const tick = () => { this.tick(); this.raf = requestAnimationFrame(tick); };
      tick();
    } catch (err) {
      console.error(err);
      this.set({ error: err.message || "This video can't be opened." });
    }
  }

  // The sound alone, taken out of the file unchanged, in memory
  async openSound() {
    if (!(await this.input.getPrimaryAudioTrack())) return;
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input: this.input, output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }),
      video: { discard: true }, showWarnings: false,
    });
    if (!conversion.isValid) return;
    await conversion.execute();
    this.soundUrl = URL.createObjectURL(new Blob([target.buffer], { type: "audio/mp4" }));
    const sound = new Audio(this.soundUrl);
    sound.preload = "auto";
    sound.onerror = () => { this.sound = null; };   // then it plays silently
    this.sound = sound;
  }

  get now() {
    if (this.sound) return this.sound.currentTime;
    return this.clock.since ? this.clock.at + (performance.now() - this.clock.since) / 1000 : this.clock.at;
  }

  // Call this from a tap: phones only allow sound then
  play() {
    if (!this.state.ready || this.state.playing) return;
    if (this.sound?.ended || this.state.time >= this.state.duration - 0.05) this.jump(0);
    this.set({ playing: true });
    this.runClock(true);
  }
  pause() { this.runClock(false); this.set({ playing: false, waiting: false }); }
  runClock(on) {
    if (this.sound) return on ? this.sound.play().catch((err) => { if (err.name !== "AbortError") this.pause(); }) : this.sound.pause();
    this.clock = { at: this.now, since: on ? performance.now() : 0 };
  }

  async jump(time) {
    const run = ++this.run;
    this.frames = [];
    this.asked = 0;
    this.from = time;        // pictures before this are only decoded, not shown
    this.fresh = true;       // draw the first one even when paused
    this.ended = false;
    this.next = null;
    if (this.sound) this.sound.currentTime = time;
    else this.clock = { at: time, since: this.clock.since && performance.now() };
    this.set({ time });
    const key = (await this.packets.getKeyPacket(time)) || (await this.packets.getFirstPacket());
    if (run !== this.run) return;
    this.next = key;
    this.feed();
  }

  // Keeps the decoder a few pictures ahead
  async feed() {
    if (this.feeding) return;
    this.feeding = true;
    while (this.next && this.frames.length + this.asked < AHEAD) {
      const { run, next } = this;
      const data = next.data.slice().buffer;
      this.asked++;
      this.worker.postMessage({ run, time: next.timestamp, data }, [data]);
      const after = await this.packets.getNextPacket(next);
      if (run === this.run) { this.next = after; this.ended = !after; }
    }
    this.feeding = false;
  }

  onFrame({ run, time, ms, picture }) {
    this.stats.decoded++;
    this.stats.ms += ms;
    this.stats.slowest = Math.max(this.stats.slowest, ms);
    if (run !== this.run) return;
    this.asked--;
    if (picture && time >= this.from - 0.05) this.frames.push({ time, picture });
    this.feed();
  }

  tick() {
    const { playing, waiting, duration } = this.state;
    const now = this.now;
    if (waiting) {
      if (this.frames.length >= AHEAD / 2 || (this.ended && !this.asked)) { this.set({ waiting: false }); this.runClock(true); }
      return;
    }
    let show = null;
    while (this.frames.length && (this.fresh || this.frames[0].time <= now + 0.005)) {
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
    if (!playing) return;
    if (!this.fresh && !this.sound?.seeking && (now >= duration - 0.02 || this.sound?.ended)) { this.pause(); return this.set({ time: duration }); }
    if (!this.frames.length && this.asked && (this.fresh || now - this.last > TOO_LATE)) {
      if (!this.fresh) this.stats.waits++;   // after a jump, a short wait is normal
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
