/*
  FORM — three modes, picked by the page you're on:
    "website" → api/submit.js adds an unpublished row in Notion
    "upload"  → api/upload.js adds an image to the gallery (needs your password)
    "archive" → api/archive.js adds a row to the open _archive tab: title and/or
                link; an image in tabs with `images` (Le Mage); name and
                description in tabs with `notes` (Le Dot)
*/
import { useEffect, useRef, useState } from "react";
import { allCategories, isGallery, isLocked } from "../config.js";
import {
  domainOf, normalizeUrl, savePassword, savedPassword, shrinkImage, submitErrorFor, tagsFrom, timeFromNow, prepareCard,
} from "../lib/cards.js";
import { addImageToArchive, addToArchive, IMAGE_TYPES, MAX_IMAGE_MB, PinError } from "../lib/archive.js";
import { useDialog } from "../lib/useDialog.js";
import { useToast } from "./Toast.jsx";
import Icon from "./Icon.jsx";
import { FormField } from "@/components/arc/form-field/form-field";

const TEXT = {
  website: { title: "Submit a website", send: "Submit", busy: "Sending…", done: "Thanks! Your suggestion was sent for review." },
  upload: { title: "Upload a screenshot", send: "Upload", busy: "Uploading…", done: "Uploaded to the gallery" },
  archive: { send: "Save", busy: "Saving…" },   // its title and message name the open tab
};

export default function FormDialog({ open, mode, activeCategory, archivePin, archiveTab, onClose, onUploaded, onArchived, onPinChanged, onPicking }) {
  const ref = useRef(null);
  const form = useRef(null);
  const titleRef = useRef(null);
  const toast = useToast();
  const [message, setMessage] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState(null);       // { file, url } in upload mode
  const [tags, setTags] = useState([]);
  const [askPassword, setAskPassword] = useState(!savedPassword());
  const [quota, setQuota] = useState(null);
  const [link, setLink] = useState("");             // the website link being typed
  const [check, setCheck] = useState(null);         // is it already in Notion? (api/check.js)
  useDialog(ref, open, onClose);

  // Fresh form each time it opens
  useEffect(() => {
    if (!open) return;
    form.current.reset();
    setMessage({ text: "", error: false });
    setPicked(null);
    setTags([]);
    setLink("");
    setAskPassword(!savedPassword());
    if (mode === "website") {
      if (activeCategory && !isGallery(activeCategory) && !isLocked(activeCategory)) {
        for (const box of form.current.querySelectorAll('[name="types"]')) box.checked = box.value === activeCategory.name;
      }
      form.current.url.focus();
      loadQuota().then(setQuota);
    } else {
      // The title, not the ✕ (focus ring) or an input (phone keyboard)
      titleRef.current?.focus();
    }
  }, [open, mode, activeCategory]);

  // Free the image preview when it changes
  useEffect(() => () => picked && URL.revokeObjectURL(picked.url), [picked]);

  // Look the link up shortly after typing stops. If the check itself fails,
  // say nothing: api/submit.js checks again when the form is sent.
  useEffect(() => {
    setCheck(null);
    const url = normalizeUrl(link);
    if (!open || mode !== "website" || !/\.[^.]{2,}$/.test(domainOf(url))) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      setCheck({ status: "checking" });
      try {
        const res = await fetch(`/api/check?url=${encodeURIComponent(url)}`, { signal: abort.signal });
        const reply = res.ok ? await res.json() : null;
        if (!abort.signal.aborted) setCheck(reply);
      } catch {
        if (!abort.signal.aborted) setCheck(null);
      }
    }, 450);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [link, open, mode]);
  const duplicate = mode === "website" && (check?.status === "published" || check?.status === "pending");

  const noLink = !link.trim();   // then it's a note: a title and description instead

  const images = mode === "archive" && archiveTab.images;
  const t = mode === "archive"
    ? { ...TEXT.archive, title: `Add to ${archiveTab.name}`, done: `Saved to ${archiveTab.name}` }
    : TEXT[mode];

  const onSubmit = async (e) => {
    e.preventDefault();
    if (duplicate) return;   // the message is already under the link
    const data = Object.fromEntries(new FormData(form.current));
    setBusy(true);
    setMessage({ text: "", error: false });
    try {
      if (mode === "archive") {
        const title = (data.archiveTitle || "").trim();
        const url = normalizeUrl(data.archiveUrl);
        const description = (data.archiveDescription || "").trim();
        if (archiveTab.notes && !title) throw new Error("Add a name.");
        if (!images && !title && !url) throw new Error("Add a title or a link.");
        const tab = archiveTab === activeCategory.tabs[0] ? "" : archiveTab.name;
        try {
          onArchived(await (images
            ? addImageToArchive(archivePin, picked?.file, { title, tab })
            : addToArchive(archivePin, { title, url, description, tab })));
        } catch (err) {
          if (err instanceof PinError) onPinChanged();
          throw err;
        }
      } else if (mode === "upload") {
        onUploaded(await uploadImage(picked?.file, data.password || savedPassword(), tagsFrom(data.tags || ""), () => setAskPassword(true)));
      } else {
        await submitWebsite({ ...data, types: new FormData(form.current).getAll("types") });
      }
      onClose();
      toast(t.done);
    } catch (err) {
      setMessage({ text: err.message || "Something went wrong. Please try again.", error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog className="dialog" ref={ref} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <form ref={form} data-grow noValidate onSubmit={onSubmit}>
        <div className="dialog-header">
          <div className="dialog-head">
            <h3 tabIndex={-1} ref={titleRef}>{t.title}</h3>
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
          </div>
          {mode === "website" && <p className="dialog-note">Submissions are reviewed before they appear on the site.</p>}
          {mode === "upload" && <p className="dialog-note">Images are shrunk before uploading and appear in the gallery right away.</p>}
          {images && <p className="dialog-note">The image is saved exactly as it is, up to {MAX_IMAGE_MB} MB.</p>}
        </div>

        <div className="dialog-body">
          {(mode === "upload" || images) && (
              <FormField label="Image" required>
                {(control) => (
                  <label className="image-pick" htmlFor={control.id}>
                    <input
                      {...control}
                      type="file"
                      accept={images ? IMAGE_TYPES : "image/*"}
                      onClick={() => onPicking(true)}
                      onChange={(e) => {
                        onPicking(false);
                        const file = e.target.files[0];
                        setPicked(file ? { file, url: URL.createObjectURL(file) } : null);
                      }}
                    />
                    {picked ? (
                      <img src={picked.url} alt="" />
                    ) : (
                      <span className="image-pick-hint"><Icon name="image" /> Tap to choose {images ? "an image" : "a screenshot"}</span>
                    )}
                  </label>
                )}
              </FormField>
          )}
          {mode === "upload" && (
            <>
              <FormField label="Tags" optional hint="Separate tags with commas">
                <input
                  type="text"
                  name="tags"
                  placeholder="e.g. onboarding, fintech, dark mode"
                  autoComplete="off"
                  onChange={(e) => setTags(tagsFrom(e.target.value))}
                />
              </FormField>
              <div className="tag-list" aria-live="polite">{tags.map((tag) => <span className="tag" key={tag}>{tag}</span>)}</div>
              {/* Only asked once; the browser remembers it afterwards */}
              {askPassword && (
                <FormField label="Password" required hint="Asked once; this browser remembers it">
                  <input type="password" name="password" autoComplete="current-password" />
                </FormField>
              )}
            </>
          )}

          {/* Both optional, with no markers or hints (as asked) */}
          {mode === "archive" && archiveTab.notes && (
            <>
              <FormField label="Name">
                <input name="archiveTitle" type="text" maxLength={200} autoComplete="off" />
              </FormField>
              <FormField label="Description">
                <textarea name="archiveDescription" rows={4} maxLength={2000} />
              </FormField>
            </>
          )}
          {mode === "archive" && !archiveTab.notes && (
            <>
              <FormField label="Title">
                <input name="archiveTitle" type="text" maxLength={200} autoComplete="off" />
              </FormField>
              {!images && (
                <FormField label="URL">
                  <input name="archiveUrl" type="url" inputMode="url" maxLength={1000} autoComplete="off" />
                </FormField>
              )}
            </>
          )}

          {mode === "website" && (
            <>
              <FormField label="Website URL" optional error={duplicate ? check.message : undefined} hint={checkHint(check) || (noLink ? "No link? Add a title and description instead" : undefined)}>
                <input name="url" type="url" placeholder="https://example.com" maxLength={500} onChange={(e) => setLink(e.target.value)} />
              </FormField>
              <FormField label="Title" required={noLink} optional={!noLink} hint={noLink ? undefined : "Leave empty to use the domain name"}>
                <input name="title" type="text" maxLength={100} />
              </FormField>
              <FormField label="Description" required={noLink} optional={!noLink} maxLength={300}>
                <textarea name="description" rows={2} placeholder="What makes it great?" />
              </FormField>
              <FormField label="Categories" required hint="Pick all that fit">
                {(control) => (
                  <div className="picks" id={control.id} role="group" aria-label="Categories" aria-describedby={control["aria-describedby"]}>
                    {allCategories.filter((c) => !isGallery(c) && !isLocked(c)).map((c) => (
                      <label className="pick" key={c.id}>
                        {/* "switch" makes iPhones tick when it's tapped */}
                        <input type="checkbox" switch="" name="types" value={c.name} />
                        {c.name}
                      </label>
                    ))}
                  </div>
                )}
              </FormField>
              {/* The quota note shows only when screenshots are running low */}
              <FormField label="Thumbnail image link" optional hint={quota?.low ? quotaText(quota) : undefined}>
                <input name="thumbnail" type="url" placeholder="https://example.com/image.png" maxLength={500} />
              </FormField>
              {/* Spam trap: hidden from people, bots tend to fill it in */}
              <label className="trap" aria-hidden="true">
                Company <input name="company" type="text" tabIndex={-1} autoComplete="off" />
              </label>
            </>
          )}

          <p className={"form-message" + (message.error ? " is-error" : "")} role="status">{message.text}</p>
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || duplicate}>{busy ? t.busy : t.send}</button>
        </div>
      </form>
    </dialog>
  );
}

function checkHint(check) {
  if (check?.status === "checking") return "Checking if it's already here…";
  if (check?.status !== "new") return undefined;
  if (!check.sameSite) return "Not in the library yet";
  return `This page is new, but ${check.sameSite} other page${check.sameSite === 1 ? "" : "s"} from this website ${check.sameSite === 1 ? "is" : "are"} already here`;
}

async function submitWebsite(data) {
  data.url = normalizeUrl(data.url);
  if (data.thumbnail) data.thumbnail = normalizeUrl(data.thumbnail);
  if (!data.url && !(data.title.trim() && data.description.trim())) throw new Error("Add a website link, or a title and a description.");
  if (!data.types.length) throw new Error("Please pick at least one category.");
  const res = await fetch("/api/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
}

async function uploadImage(file, password, tags, onWrongPassword) {
  if (!file) throw new Error("Please choose an image.");
  if (!password) throw new Error("Please enter your password.");
  const image = await shrinkImage(file);
  const res = await fetch("/api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Upload-Password": password },
    body: JSON.stringify({ image, tags }),
  });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) {
    savePassword("");          // forget a wrong password and ask again
    onWrongPassword();
    throw new Error("That password isn't right.");
  }
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  savePassword(password);
  return prepareCard(reply.card);
}

// Screenshots left today (api/quota.js); checked once per visit
let quotaRequest = null;
function loadQuota() {
  quotaRequest ||= fetch("/api/quota").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return quotaRequest;
}
function quotaText(quota) {
  const back = quota.resetAt ? ` They're back ${timeFromNow(quota.resetAt)}.` : "";
  return quota.out
    ? `Preview screenshots are paused for today, so your submission's image will be added later.${back}`
    : `Only ${quota.remaining} preview screenshot${quota.remaining === 1 ? "" : "s"} left today — images for new submissions may be added later.`;
}
