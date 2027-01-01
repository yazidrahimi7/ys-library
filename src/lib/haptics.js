/*
  HAPTICS — a tiny vibration when you tap a button, card, tab or menu item.

  Android: the browser's vibration feature (PATTERNS below).

  iPhone/iPad: Safari has no vibration for websites, but it ticks when a
  finger flips a "switch" checkbox. Since iOS 26.5 only a real tap counts, so
  every button gets an invisible label on top that flips a hidden switch
  (the approach of github.com/tijnjh/ios-haptics). That means one light tick
  per tap, and none for things that aren't taps ("Saved", a wrong PIN). A long
  press ticks when the finger lifts, if it lifts soon (see CardMenu.jsx).
  Apple may stop this one day; then nothing happens.

  Computers: nothing happens.
*/

// Milliseconds: buzz, pause, buzz...
const PATTERNS = {
  tap: 10,               // any button
  press: 18,             // long press opened the menu
  success: [12, 60, 18],
  error: [24, 50, 24, 50, 24],
};

// What counts as a button. (Category chips, label.pick, are real switches on
// iPhone already: see FormDialog.jsx.)
const TAPPABLE = "button, a[href], [role='menuitem'], .sidebar-backdrop";
const TAPPABLE_ANDROID = TAPPABLE + ", label.pick, label.image-pick";
const SAME_TAP_MS = 60;  // tapping a label also "clicks" its checkbox: count once

const isIOS = () => !navigator.vibrate && navigator.maxTouchPoints > 0 && "switch" in HTMLInputElement.prototype;

export function haptic(name = "tap") {
  try { navigator.vibrate?.(PATTERNS[name]); } catch { /* no vibration is fine */ }
}

// Covers the whole page, so new buttons get it by themselves
export function startHaptics() {
  if (isIOS()) return startSwitches();
  if (!navigator.vibrate) return;
  let last = 0;
  document.addEventListener("click", (e) => {
    if (!e.isTrusted || !e.target.closest?.(TAPPABLE_ANDROID)) return;
    if (e.timeStamp - last < SAME_TAP_MS) return;
    last = e.timeStamp;
    haptic("tap");
  });
}

/* ---------- iPhone and iPad ---------- */

const isCover = (el) => el?.classList?.contains("haptic");

function cover(el) {
  const label = document.createElement("label");
  label.className = "haptic";            // placed over the button in styles.css
  label.setAttribute("aria-hidden", "true");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  // The switch's own events must not reach the button: it would act twice
  for (const type of ["click", "input", "change"]) input.addEventListener(type, (e) => e.stopPropagation());
  label.append(input);
  // The cover is placed relative to its button. Card links stretch over their
  // whole card, and so does their cover.
  if (!el.classList.contains("card-link") && getComputedStyle(el).position === "static") el.style.position = "relative";
  el.append(label);
}

function coverAll() {
  for (const el of document.querySelectorAll(TAPPABLE)) {
    if (!isCover(el.lastElementChild) && ![...el.children].some(isCover)) cover(el);
  }
}

function startSwitches() {
  // Cover buttons as they appear, at most once per frame
  let frame = 0;
  const later = () => { frame ||= requestAnimationFrame(() => { frame = 0; coverAll(); }); };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  later();

  // A tap on a label flips its switch INSTEAD of following the link or sending
  // the form around it, so do that here (after the page's own click handlers)
  window.addEventListener("click", (e) => {
    if (!isCover(e.target) || e.defaultPrevented) return;
    const el = e.target.closest("a[href], button");
    if (el?.matches("a")) el.cloneNode(false).click();
    else if (el?.type === "submit" && el.form && !el.disabled) {
      // After the tick: sending changes the button's text, which removes the cover
      setTimeout(() => el.form?.requestSubmit(el));
    }
  });
}
