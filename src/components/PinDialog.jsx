/*
  PIN SCREEN — opens the locked folder (_archive) with a 6-digit PIN.
  The six cells (Otp.tsx) take the on-screen keypad, typing and paste.
  A right PIN fuses the cells into "Unlocked"; a wrong one shivers and empties.
*/
import { useEffect, useRef, useState } from "react";
import { fetchArchive, PinError } from "../lib/archive.js";
import { haptic } from "../lib/haptics.js";
import { useDialog } from "../lib/useDialog.js";
import Icon from "./Icon.jsx";
import Otp from "./Otp.tsx";

const PIN_LENGTH = 6;
const PIN_TEXT = "Use your 6-digit PIN to open this folder.";

export default function PinDialog({ open, onClose, onUnlock }) {
  const ref = useRef(null);
  const [text, setText] = useState({ message: PIN_TEXT, error: false });
  const [round, setRound] = useState(0);   // a fresh row each time it opens
  const result = useRef(null);             // the archive rows a right PIN fetched
  useDialog(ref, open, onClose);

  useEffect(() => {
    if (!open) return;
    setText({ message: PIN_TEXT, error: false });
    setRound((n) => n + 1);
  }, [open]);

  // Right PIN → true (and keep the rows); wrong PIN → false; anything else → error
  const verify = async (pin) => {
    setText({ message: PIN_TEXT, error: false });
    try {
      result.current = await fetchArchive(pin);
      haptic("success");
      return true;
    } catch (err) {
      if (err instanceof PinError) return false;
      throw err;
    }
  };

  return (
    <dialog className="pin" ref={ref} aria-labelledby="pin-title">
      <button className="icon-btn pin-close" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      <div className="pin-body">
        <div className="pin-lock" aria-hidden="true"><Icon name="lock" /></div>
        <h2 className="pin-title" id="pin-title">Enter your PIN</h2>
        <p className={"pin-text" + (text.error ? " is-error" : "")} role="status">{text.message}</p>
        {open && (
          <Otp
            key={round}
            length={PIN_LENGTH}
            autoFocus
            keypad
            verify={verify}
            onDone={(pin) => onUnlock(pin, result.current || [])}
            onReject={(err) => { haptic("error"); setText({ message: err?.message || "Wrong PIN. Try again.", error: true }); }}
          />
        )}
      </div>
    </dialog>
  );
}
