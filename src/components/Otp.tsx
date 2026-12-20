import { useEffect, useId, useRef, useState } from "react";
import { Check, Delete } from "lucide-react";

/* ══ One-time code (the _archive PIN) ═════════════════════
   From the code you pasted, with three changes for the site:
     - the answer comes from `verify` (the real PIN check),
       not from an Accept / Reject knob
     - `onDone` runs once the cells have fused into "Unlocked"
     - cells are a little bigger, to suit a full-screen PIN pad

   Six small cells and a caret. Digits rise into their cells;
   a right code draws the cells together until they fuse into
   one capsule, and a wrong one sends a shiver down the row and
   drains the digits out.

   One invisible input sits over the row and the cells are drawn
   underneath it, so paste, autofill, backspace and screen
   readers all work as in a normal field.

   The cells sit under a blur-and-threshold ("goo") SVG filter.
   Verifying slides them to the middle while a capsule grows out
   of the same point; as they close, the filter joins them into
   one shape. The filter must never touch text (it would eat the
   glyph edges), so digits and the label sit outside it. */

function useGoo(blur = 7, cut = 28) {
  /* useId yields ":r0:" — legal in an id but not in url(#…) */
  const id = `goo-${useId().replace(/:/g, "")}`;
  const goo = (
    <svg className="liq-defs" aria-hidden="true" focusable="false">
      <defs>
        <filter id={id} x="-50%" y="-50%" width="200%" height="200%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="smear" />
          <feColorMatrix
            in="smear"
            type="matrix"
            values={`1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${cut} ${-(cut / 2)}`}
          />
        </filter>
      </defs>
    </svg>
  );
  return { id, url: `url(#${id})`, goo };
}

const stillness = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/* how long a cell takes to swell and settle when a digit lands */
const POP_MS = 260;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

/* a cell, and the air between two */
const W = 44;
const H = 54;
const G = 10;
/* the capsule a right code becomes */
const CAP = 150;
/* the merge is a spring a little under critical, so the capsule runs
   past its size and comes back — which reads as liquid */
const MERGE = (() => {
  const k = 0.075;
  const zeta = 0.42;
  return { k, d: 1 - 2 * zeta * Math.sqrt(k) };
})();
const SHAKE_MS = 620;
/* after fusing, how long "Unlocked" shows before the folder opens */
const DONE_MS = 650;

type Phase = "type" | "check" | "ok" | "no";

export function Otp({
  length = 6,
  corner = 12,
  /* checks the code: resolve true to accept, false or throw to reject */
  verify,
  /* runs after a right code has fused */
  onDone,
  /* runs when a code is rejected (with the error, if verify threw) */
  onReject,
  /* label inside the capsule */
  doneLabel = "Unlocked",
  autoFocus = false,
  /* show an on-screen number pad under the cells */
  keypad = false,
}: {
  length?: number;
  corner?: number;
  verify: (code: string) => Promise<boolean>;
  onDone?: (code: string) => void;
  onReject?: (error?: unknown) => void;
  doneLabel?: string;
  autoFocus?: boolean;
  keypad?: boolean;
}) {
  const n = length === 4 ? 4 : 6;
  const r = clamp(corner, 0, H / 2);
  const rowW = n * W + (n - 1) * G;
  const still = stillness();

  const [code, setCode] = useState("");
  const [phase, setPhase] = useState<Phase>("type");
  const [focus, setFocus] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  const caret = useRef({ x: W / 2, v: 0 });
  const popAt = useRef<number[]>([]);
  const merge = useRef({ m: 0, v: 0, to: 0 });
  const shook = useRef(0);
  const timers = useRef<number[]>([]);
  const raf = useRef(0);
  const [, setTick] = useState(0);
  const live = useRef({ code, n });
  live.current = { code, n };

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  /* one loop: runs while something moves, then stops itself */
  const wake = () => {
    if (raf.current) return;
    let prev = 0;
    const tick = (t: number) => {
      const dt = prev ? clamp((t - prev) / 16.67, 0, 2.5) : 1;
      prev = t;
      let busy = false;
      const { code: c, n: count } = live.current;

      /* the caret, on a spring with a little give */
      const target = Math.min(c.length, count - 1) * (W + G) + W / 2;
      const k = caret.current;
      if (still) { k.x = target; k.v = 0; }
      else {
        k.v += (target - k.x) * 0.2 * dt;
        k.v *= Math.pow(0.62, dt);
        k.x += k.v * dt;
        if (Math.abs(target - k.x) < 0.05 && Math.abs(k.v) < 0.05) { k.x = target; k.v = 0; }
        else busy = true;
      }

      /* the merge, sprung */
      const mg = merge.current;
      if (mg.m !== mg.to || mg.v !== 0) {
        if (still) { mg.m = mg.to; mg.v = 0; }
        else {
          mg.v += (mg.to - mg.m) * MERGE.k * dt;
          mg.v *= Math.pow(MERGE.d, dt);
          mg.m += mg.v * dt;
          if (Math.abs(mg.to - mg.m) < 0.0008 && Math.abs(mg.v) < 0.0008) { mg.m = mg.to; mg.v = 0; }
          else busy = true;
        }
      }

      if (t - shook.current < SHAKE_MS + 200) busy = true;
      /* checking breathes until the answer comes */
      if (phaseRef.current === "check") busy = true;

      setTick((x) => x + 1);
      if (popAt.current.some((at) => t - at < POP_MS)) busy = true;
      raf.current = busy ? requestAnimationFrame(tick) : 0;
    };
    raf.current = requestAnimationFrame(tick);
  };
  const phaseRef = useRef<Phase>(phase);
  phaseRef.current = phase;

  useEffect(() => () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    timers.current.forEach(window.clearTimeout);
  }, []);
  useEffect(() => { wake(); }, [code, n, phase]);
  useEffect(() => { if (autoFocus) input.current?.focus({ preventScroll: true }); }, [autoFocus]);

  const fuse = (to: 0 | 1) => {
    merge.current = { ...merge.current, to };
    wake();
  };

  const reject = (error?: unknown) => {
    setPhase("no");
    shook.current = performance.now();
    wake();
    onReject?.(error);
    later(() => {
      setCode("");
      setPhase("type");
      input.current?.focus({ preventScroll: true });
    }, SHAKE_MS + n * 45 + 160);
  };

  const onChange = (raw: string) => {
    if (phase !== "type") return;
    const next = raw.replace(/\D/g, "").slice(0, n);
    /* each new digit swells its cell — a paste runs along the row */
    if (!still && next.length > code.length) {
      const t0 = performance.now();
      for (let i = code.length; i < next.length; i++) popAt.current[i] = t0 + (i - code.length) * 45;
      wake();
    }
    setCode(next);
    if (next.length < n) return;
    /* full: check it (at least a short beat, so the breath shows) */
    setPhase("check");
    const started = performance.now();
    verify(next).then(
      (ok) => {
        const wait = still ? 0 : Math.max(0, 420 - (performance.now() - started));
        later(() => {
          if (!ok) { reject(); return; }
          setPhase("ok");
          fuse(1);
          input.current?.blur();
          later(() => onDone?.(next), still ? 0 : DONE_MS);
        }, wait);
      },
      (error) => reject(error)
    );
  };

  /* ── the number pad ───────────────────────────────────────
     Feeds the same onChange as typing, so a tap and a key press
     are one path. On touch screens the hidden field asks for no
     system keyboard, so only the pad shows. */
  const touch = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
  const press = (digit: string) => onChange(live.current.code + digit);
  const back = () => { if (phase === "type") setCode((c) => c.slice(0, -1)); };
  /* tapping a key keeps focus (and the caret) in the field */
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();

  /* ── where everything is this frame ──────────────────────── */
  const now = performance.now();
  const raw = merge.current.m;
  const m = clamp(raw, 0, 1);
  const home = (i: number) => i * (W + G);
  const mid = (rowW - W) / 2;
  const since = now - shook.current;
  const shaking = phase === "no" && since < SHAKE_MS && !still;
  const shake = (i: number) =>
    shaking ? 5 * Math.exp(-since / 190) * Math.sin((since / 1000) * Math.PI * 2 * 10 + i * 0.55) : 0;
  const cellX = (i: number) => mix(home(i), mid, m) + shake(i);
  const pop = (i: number) => {
    const at = popAt.current[i];
    if (at === undefined) return 1;
    const u = (now - at) / POP_MS;
    return u > 0 && u < 1 ? 1 + 0.04 * Math.sin(Math.PI * u) : 1;
  };
  /* checking: a soft wave of breath through the cells */
  const breath = (i: number) => {
    if (phase !== "check" || still) return pop(i);
    const u = ((now % 900) / 900) * (n + 2) - i;
    return 1 - 0.07 * (u > 0 && u < 2 ? Math.sin((u / 2) * Math.PI) : 0);
  };
  const over = raw - 1;
  const capW = CAP * smooth(0.3, 1, m) * (1 + Math.max(-0.12, over) * 0.9);
  const capSy = 1 - Math.max(-0.12, over) * 0.55;
  const cellR = mix(r, H / 2, smooth(0.15, 0.7, m));
  const typing = phase === "type" && focus;

  const { url, goo } = useGoo(3, 24);

  return (
    <div className="otp" data-phase={phase}>
      <div className="otp-row" style={{ width: rowW, height: H }}>
        {/* the cells and the capsule: one colour, under the filter */}
        <div className="otp-goo" aria-hidden="true" style={{ filter: still ? undefined : url }}>
          {Array.from({ length: n }, (_, i) => (
            <span
              key={i}
              className="otp-cell"
              style={{
                width: W,
                height: H,
                borderRadius: cellR,
                transform: `translateX(${cellX(i).toFixed(2)}px) scale(${breath(i).toFixed(3)})`,
              }}
            />
          ))}
          {capW > 0.5 && (
            <span
              className="otp-cell"
              style={{
                width: capW,
                height: H,
                borderRadius: H / 2,
                transform: `translateX(${((rowW - capW) / 2).toFixed(2)}px) scaleY(${capSy.toFixed(3)})`,
              }}
            />
          )}
        </div>

        {/* the digits — shown as dots, since it's a PIN */}
        {Array.from({ length: n }, (_, i) => {
          const d = code[i];
          const x = cellX(i);
          /* a wrong code drains right to left */
          const out = phase === "no" && !still ? smooth(0, 1, (since - 300 - (n - 1 - i) * 45) / 220) : 0;
          return (
            <span
              key={i}
              className="otp-slot"
              style={{
                width: W,
                height: H,
                transform: `translateX(${x.toFixed(2)}px)`,
                opacity: 1 - smooth(0, 0.45, m),
              }}
            >
              {d && (
                <span
                  key={`${i}-${d}`}
                  className="otp-digit"
                  style={{ translate: `0 ${(out * 8).toFixed(2)}px`, opacity: 1 - out }}
                />
              )}
            </span>
          );
        })}

        {/* the caret, stretched by its own speed */}
        <i
          className="otp-caret"
          data-on={typing && code.length < n && m < 0.08 ? "true" : "false"}
          style={{
            height: H - 24,
            top: 12,
            transform: `translateX(${(caret.current.x - 1).toFixed(2)}px) scaleX(${(1 + Math.min(5, Math.abs(caret.current.v) * 0.9)).toFixed(3)})`,
          }}
        />

        {/* what the capsule says */}
        <span className="otp-ok" style={{ opacity: smooth(0.72, 1, m), scale: `${mix(0.92, 1, smooth(0.72, 1, m))}` }}>
          <Check size={16} strokeWidth={2.25} aria-hidden="true" />
          {doneLabel}
        </span>

        <input
          ref={input}
          className="otp-field"
          value={code}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          inputMode={keypad && touch ? "none" : "numeric"}
          type="text"
          autoComplete="off"
          /* a PIN box is not a login: keep password managers out of it */
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
          maxLength={n}
          aria-label={phase === "ok" ? doneLabel : `${n}-digit PIN`}
          spellCheck={false}
        />
      </div>
      {goo}
      {keypad && (
        <div className="otp-keys" role="group" aria-label="Number pad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button key={d} type="button" className="otp-key" onPointerDown={keep} onClick={() => press(d)} disabled={phase !== "type"}>{d}</button>
          ))}
          <span aria-hidden="true" />
          <button type="button" className="otp-key" onPointerDown={keep} onClick={() => press("0")} disabled={phase !== "type"}>0</button>
          <button type="button" className="otp-key otp-key-back" aria-label="Delete" onPointerDown={keep} onClick={back} disabled={phase !== "type" || !code}>
            <Delete size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export default Otp;
