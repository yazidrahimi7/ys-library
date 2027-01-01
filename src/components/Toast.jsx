/*
  TOAST — a small message that slides in at the bottom (bottom right on
  desktop) and goes away by itself after a few seconds, or with its ✕.
  `stay: true` keeps it until its ✕ is pressed.
  `action: { label, onClick }` adds a button (e.g. Undo) and stays a bit longer.
  Use: const toast = useToast(); toast("Saved"); toast("Oops", { error: true });
*/
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import { haptic } from "../lib/haptics.js";

const TOAST_MS = 4000;
const TOAST_ACTION_MS = 8000;
const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);   // { id, message, error, leaving }
  const timer = useRef(null);

  const hide = useCallback((id) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 300);
  }, []);

  const show = useCallback((message, { error = false, icon = null, stay = false, onDismiss = null, action = null } = {}) => {
    if (error) haptic("error");
    else if (!icon) haptic("success");   // not for reminders and "working on it"
    const id = Date.now() + Math.random();
    // One at a time: the previous one leaves as the new one arrives
    setToasts((list) => [...list.map((t) => ({ ...t, leaving: true })), { id, message, error, icon, onDismiss, action, leaving: false }]);
    setTimeout(() => setToasts((list) => list.filter((t) => !t.leaving || t.id === id)), 300);
    clearTimeout(timer.current);
    if (!stay) timer.current = setTimeout(() => hide(id), action ? TOAST_ACTION_MS : TOAST_MS);
  }, [hide]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toasts.map((t) => <Toast key={t.id} toast={t} onClose={() => { t.onDismiss?.(); hide(t.id); }} onAction={() => { t.action.onClick(); hide(t.id); }} />)}
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ toast, onClose, onAction }) {
  const [visible, setVisible] = useState(false);
  // Appear on the next frames, so the slide-in transition runs
  useEffect(() => {
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
    return () => cancelAnimationFrame(raf);
  }, []);

  const cls = ["toast", toast.error && "is-error", visible && !toast.leaving && "is-visible", toast.leaving && "is-leaving"]
    .filter(Boolean).join(" ");
  return (
    <div className={cls}>
      <Icon name={toast.icon || (toast.error ? "circle-x" : "circle-check")} className="toast-icon" />
      <span className="toast-text">{toast.message}</span>
      {toast.action && <button className="toast-action" onClick={onAction}>{toast.action.label}</button>}
      <button className="icon-btn toast-close" aria-label="Dismiss" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  );
}
