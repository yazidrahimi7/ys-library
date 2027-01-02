/*
  Decodes AV1 pictures away from the page, so buttons stay quick.
  The decoder is dav1d, as built by ogv.js 1.9.0 (see LICENSE.txt).
  The address says the video's size: worker.js?460x816
  In:  { run, time, data }   Out: { run, time, ms, picture }
*/
// A tiny WebAssembly file that is only valid where "SIMD" (faster maths) works
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
const fast = WebAssembly.validate(SIMD);
const name = `ogv-decoder-video-av1-${fast ? "simd-" : ""}wasm`;
importScripts(`${name}.js`);

// The decoder comes with 64 KB of stack; real videos need more and crash it.
// "sp" was added by scripts/patch-av1-decoder.mjs
const STACK = 8 * 1024 * 1024;
let wasm;
function instantiateWasm(imports, done) {
  fetch(`${name}.wasm?sp`)
    .then((res) => { if (!res.ok) throw new Error(`The AV1 decoder didn't load (${res.status})`); return res.arrayBuffer(); })
    .then((bytes) => WebAssembly.instantiate(bytes, imports))
    .then(({ instance }) => { wasm = instance.exports; done(instance); })
    .catch(failed);
  return {};
}
function moreStack(made) {
  const from = made._malloc(STACK);
  if (!from) throw new Error("Not enough memory for the AV1 decoder");
  wasm.sp.value = (from + STACK) & ~15;   // it grows downwards
}
const failed = (err) => postMessage({ type: "error", message: String(err?.message || err) });

const [width, height] = location.search.slice(1).split("x").map(Number);
const videoFormat = {
  width, height, chromaWidth: (width + 1) >> 1, chromaHeight: (height + 1) >> 1,
  cropLeft: 0, cropTop: 0, cropWidth: width, cropHeight: height, displayWidth: width, displayHeight: height,
};

let decoder;
let todo = [], newest = 0, busy = false;
const ready = (fast ? OGVDecoderVideoAV1SIMDW : OGVDecoderVideoAV1W)({ videoFormat, instantiateWasm })
  .then((made) => new Promise((done) => { moreStack(made); made.init(() => { decoder = made; postMessage({ type: "ready", fast }); done(); }); }));
ready.catch(failed);

onmessage = async ({ data }) => {
  newest = data.run;
  todo.push(data);
  await ready;
  if (!busy) { busy = true; next(); }
};

// One picture at a time, so a jump can skip what's no longer needed
const turn = new MessageChannel();
turn.port1.onmessage = next;
function next() {
  todo = todo.filter((t) => t.run === newest);
  const job = todo.shift();
  if (!job) { busy = false; return; }
  const { run, time, data } = job;
  const start = performance.now();
  try { decode(run, time, data, start); } catch (err) { return failed(err); }
  turn.port2.postMessage(0);
}
function decode(run, time, data, start) {
  decoder.processFrame(data, (ok) => {
    const ms = performance.now() - start;
    const f = ok ? decoder.frameBuffer : null;
    decoder.frameBuffer = null;
    if (!f) return postMessage({ type: "frame", run, time, ms, picture: null });
    const { width, height, chromaWidth, chromaHeight, displayWidth, displayHeight } = f.format;
    const planes = [f.y, f.u, f.v].map(({ bytes, stride }) => ({ bytes, stride }));
    const buffers = [...new Set(planes.map((p) => p.bytes.buffer))];
    postMessage({ type: "frame", run, time, ms, picture: { width, height, chromaWidth, chromaHeight, displayWidth, displayHeight, planes } }, buffers);
  });
}
