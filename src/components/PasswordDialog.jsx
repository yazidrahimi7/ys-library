/*
  PASSWORD — asked once per browser, the first time you delete a card.
  `item` is the card to delete (null = closed); onConfirm(password) deletes it.
*/
import { useEffect, useRef, useState } from "react";
import { displayTitle } from "../lib/cards.js";
import { useDialog } from "../lib/useDialog.js";
import Icon from "./Icon.jsx";
import { FormField } from "@/components/arc/form-field/form-field";

export default function PasswordDialog({ item, onConfirm, onClose }) {
  const ref = useRef(null);
  const input = useRef(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");   // stays while the dialog fades out
  useDialog(ref, Boolean(item), onClose);

  useEffect(() => {
    if (!item) return;
    setTitle(displayTitle(item.title));
    setError("");
    input.current.value = "";
    input.current.focus();
  }, [item]);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!input.current.value) return setError("Please enter your password.");
    setBusy(true);
    setError("");
    try {
      await onConfirm(input.current.value);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog className="dialog" ref={ref} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <form data-grow noValidate onSubmit={onSubmit}>
        <div className="dialog-header">
          <div className="dialog-head">
            <h3>Delete “{title}”?</h3>
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
          </div>
          <p className="dialog-note">It leaves the site and gets the “delete” tag in Notion.</p>
        </div>
        <div className="dialog-body" style={{ paddingBottom: 14 }}>
          <FormField label="Password" hint="Your upload password. Asked once; this browser remembers it" error={error || undefined}>
            <input ref={input} type="password" autoComplete="current-password" />
          </FormField>
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
        </div>
      </form>
    </dialog>
  );
}
