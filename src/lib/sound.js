/*
  SOUNDS — short interface sounds from public/sounds/<name>.wav.
  A sound that isn't there is simply skipped, so the site works without it.
  Sounds start quiet (VOLUME) and respect "reduce motion" as a sign the
  visitor wants a calmer interface.
*/
const VOLUME = 0.5;
const cache = new Map();   // name → Promise<AudioBuffer | null>
let context = null;

function load(name) {
  if (!cache.has(name)) {
    cache.set(name, fetch(`/sounds/${name}.wav`)
      .then((r) => (r.ok && (r.headers.get("content-type") || "").startsWith("audio") ? r.arrayBuffer() : null))
      .then((data) => (data ? getContext().decodeAudioData(data) : null))
      .catch(() => null));
  }
  return cache.get(name);
}

function getContext() {
  context ||= new (window.AudioContext || window.webkitAudioContext)();
  return context;
}

export async function playSound(name) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try {
    const ctx = getContext();
    if (ctx.state === "suspended") await ctx.resume();   // phones need a tap first; this runs from one
    const buffer = await load(name);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = VOLUME;
    source.buffer = buffer;
    source.connect(gain).connect(ctx.destination);
    source.start();
  } catch {
    // No sound is fine
  }
}

// Load sounds early so the first one plays on time
export function preloadSound(name) { load(name); }
