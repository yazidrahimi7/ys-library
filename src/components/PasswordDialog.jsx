/*
  PASSWORD — asked once per browser, the first time you delete a card or
  retake its screenshot. `request` is { item, action } (null = closed), with
  an action from ACTIONS; onConfirm(password) does it.
*/
import { useEffect, useRef, useState } from "react";
import { displayTitle } from "../lib/cards.js";
import { useDialog } from "../lib/useDialog.js";
import Icon from "./Icon.jsx";
import { FormField } from "@/components/arc/form-field/form-field";

const ACTIONS = {
  delete: {
    heading: (title) => `Delete “${title}”?`,
    note: "It leaves the site and gets the “delete” tag in Notion.",
    button: "Delete",
    busy: "Deleting…",
  },
  retake: {
    heading: (title) => `Retake “${title}”?`,
    note: "Takes a new screenshot of the website and saves it in Notion.",
    button: "Retake",
    busy: "Checking…",
  },
  preview: {
    heading: (title) => `New picture for “${title}”?`,
    note: "Uses the website's social preview image and saves it in Notion.",
    button: "Use preview",
    busy: "Checking…",
  },
};

export default function PasswordDialog({ request, onConfirm, onClose }) {
  const ref = useRef(null);
  const input = useRef(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState({ title: "", action: "delete" });   // stays while the dialog fades out
  const text = ACTIONS[shown.action];
  useDialog(ref, Boolean(request), onClose);

  useEffect(() => {
    if (!request) return;
    setShown({ title: displayTitle(request.item.title), action: request.action });
    setError("");
    input.current.value = "";
    input.current.focus();
  }, [request]);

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
            <h3>{text.heading(shown.title)}</h3>
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
          </div>
          <p className="dialog-note">{text.note}</p>
        </div>
        <div className="dialog-body" style={{ paddingBottom: 14 }}>
          <FormField label="Password" hint="Your upload password. Asked once; this browser remembers it" error={error || undefined}>
            <input ref={input} type="password" autoComplete="current-password" />
          </FormField>
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? text.busy : text.button}</button>
        </div>
      </form>
    </dialog>
  );
}
