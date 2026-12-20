import { useEffect, useRef } from "react";

// Drives a native <dialog> from React: `open` shows it as a modal (on top of
// everything, with a backdrop, Esc to close); closing it any way calls onClose.
export function useDialog(ref, open, onClose) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [ref, open]);

  useEffect(() => {
    const dialog = ref.current;
    const handle = () => onCloseRef.current?.();
    dialog.addEventListener("close", handle);
    return () => dialog.removeEventListener("close", handle);
  }, [ref]);
}
