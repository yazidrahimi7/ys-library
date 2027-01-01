/*
  HAPTICS — a tiny vibration when you tap a button, card, tab or menu item.

  Android: the browser's vibration feature.
  iPhone/iPad: Safari has no vibration for websites. It does tick when a
  "switch" checkbox flips (iOS 18 and later), so we flip a hidden one. That's
  a workaround: a future iOS may ignore it, and then nothing happens.
  Computers: nothing happens.
*/

// Milliseconds: buzz, pause, buzz...
const PATTERNS = {
  tap: 10,               // any button
  press: 18,             // long press opened the menu
  success: [12, 60, 18],
  error: [24, 50, 24, 50, 24],
};

// What counts as a button
const TAPPABLE = "button, a[href], [role='menuitem'], label.pick, label.image-pick, .card, .sidebar-backdrop";
const SAME_TAP_MS = 60;  // tapping a label also "clicks" its checkbox: count once

let switchLabel = null;
function flipSwitch() {
  if (!switchLabel) {
    switchLabel = document.createElement("label");
    switchLabel.style.display = "none";
    switchLabel.setAttribute("aria-hidden", "true");
    switchLabel.innerHTML = '<input type="checkbox" switch>';
    // Keep these fake clicks away from the rest of the page
    switchLabel.addEventListener("click", (e) => e.stopPropagation());
    document.head.append(switchLabel);
  }
  switchLabel.click();
}

export function haptic(name = "tap") {
  try {
    if (navigator.vibrate) navigator.vibrate(PATTERNS[name]);
    else if (navigator.maxTouchPoints > 0) flipSwitch();
  } catch {
    // No vibration is fine
  }
}

// One listener for the whole page, so new buttons get it by themselves
export function startHaptics() {
  let last = 0;
  document.addEventListener("click", (e) => {
    if (!e.isTrusted || !e.target.closest?.(TAPPABLE)) return;
    if (e.timeStamp - last < SAME_TAP_MS) return;
    last = e.timeStamp;
    haptic("tap");
  });
}
