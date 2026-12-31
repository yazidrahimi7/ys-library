import { useEffect, useRef } from "react";

// Drives a native <dialog> from React: `open` shows it as a modal (on top of
// everything, with a backdrop, Esc to close); closing it any way calls onClose.
// The box grows out of the spot you pressed and shrinks back to it.
let pressed = null;
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    // Keyboard "clicks" have no position: use the middle of the button
    const r = e.detail === 0 ? e.target.getBoundingClientRect?.() : null;
    pressed = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: e.clientX, y: e.clientY };
  }, true);
}
function growFrom(dialog) {
  const box = dialog.querySelector("[data-grow]");
  if (box && pressed) box.style.transformOrigin = `${pressed.x - box.offsetLeft}px ${pressed.y - box.offsetTop}px`;
}

export function useDialog(ref, open, onClose) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) { dialog.showModal(); growFrom(dialog); }
    if (!open && dialog.open) dialog.close();
  }, [ref, open]);

  useEffect(() => {
    const dialog = ref.current;
    const handle = () => onCloseRef.current?.();
    dialog.addEventListener("close", handle);
    return () => dialog.removeEventListener("close", handle);
  }, [ref]);
}
