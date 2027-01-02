/*
  Lets public/av1/worker.js give the AV1 decoder more stack.
  ogv.js 1.9.0 builds it with 64 KB, which real videos overflow: it crashes at
  the second picture. This adds the stack pointer to what the .wasm files
  export (as "sp"); nothing else in them changes.

  Only needed after replacing those files:  node scripts/patch-av1-decoder.mjs
*/
import { readFileSync, writeFileSync } from "node:fs";

const leb = (n) => { const out = []; do { const b = n & 127; n >>>= 7; out.push(n ? b | 128 : b); } while (n); return out; };

for (const name of ["simd-wasm", "wasm"]) {
  const file = new URL(`../public/av1/ogv-decoder-video-av1-${name}.wasm`, import.meta.url);
  const bytes = readFileSync(file);
  let at = 8;
  const read = () => { let n = 0, shift = 0, b; do { b = bytes[at++]; n |= (b & 127) << shift; shift += 7; } while (b & 128); return n >>> 0; };
  while (at < bytes.length) {
    const start = at, id = bytes[at++], end = read() + at;
    if (id !== 7) { at = end; continue; }                       // 7: the exports
    const count = read(), list = bytes.subarray(at, end);
    if (WebAssembly.Module.exports(new WebAssembly.Module(bytes)).some((e) => e.name === "sp")) { console.log(name, "already done"); break; }
    const body = Buffer.concat([Buffer.from(leb(count + 1)), list, Buffer.from([2, 0x73, 0x70, 3, 0])]);   // "sp": global 0
    const made = Buffer.concat([bytes.subarray(0, start), Buffer.from([7, ...leb(body.length)]), body, bytes.subarray(end)]);
    new WebAssembly.Module(made);                               // throws if it's broken
    writeFileSync(file, made);
    console.log(name, "done");
    break;
  }
}
