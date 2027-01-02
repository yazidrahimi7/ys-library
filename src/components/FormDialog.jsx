/*
  FORM — three modes, picked by the page you're on:
    "website" → api/submit.js adds an unpublished row in Notion
    "upload"  → api/upload.js adds an image to the gallery (needs your password)
    "archive" → api/archive.js adds a row to the open _archive tab: title and/or
                link; an image in tabs with `images` (Le Mage); name,
                description and an optional video in tabs with `notes` (Le Dot)
*/
import { useEffect, useRef, useState } from "react";
import { allCategories, isGallery, isLocked } from "../config.js";
import {
  domainOf, normalizeUrl, savePassword, savedPassword, shrinkImage, submitErrorFor, tagsFrom, timeFromNow, prepareCard,
} from "../lib/cards.js";
import { addImageToArchive, addToArchive, IMAGE_TYPES, MAX_IMAGE_MB, MAX_VIDEO_MB, PinError, uploadVideo, VIDEO_TYPES, videoProblem } from "../lib/archive.js";
import { useDialog } from "../lib/useDialog.js";
import { useToast } from "./Toast.jsx";
import Icon from "./Icon.jsx";
import { FormField } from "@/components/arc/form-field/form-field";

// Each message belongs to a field ({ url: "…" }) or to the whole form ({ form: "…" })
class FieldError extends Error {
  constructor(field, message) { super(message); this.field = field; }
}
// Opening a form shouldn't pop up the phone keyboard over it
const hasMouse = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;

const TEXT = {
  website: { title: "New submission", send: "Submit", busy: "Sending…", done: "Thanks! Your suggestion was sent for review." },
  upload: { title: "New screenshot", send: "Upload", busy: "Uploading…", done: "Uploaded to the gallery" },
  archive: { send: "Save", busy: "Saving…" },   // its title and message name the open tab
};

export default function FormDialog({ open, mode, activeCategory, archivePin, archiveTab, onClose, onUploaded, onArchived, onPinChanged, onPicking }) {
  const ref = useRef(null);
  const form = useRef(null);
  const titleRef = useRef(null);
  const fileInput = useRef(null);                   // website mode: the hidden file picker
  const toast = useToast();
  const [errors, setErrors] = useState({});
  const [failed, setFailed] = useState(0);          // counts failed sends, to move the focus
  const [types, setTypes] = useState([]);           // website mode: the chosen categories
  const [picking, setPicking] = useState(false);    // the category list is open
  const draft = useRef(false);                      // closed half-filled: keep it for next time
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState(null);       // the chosen image: { file, url }
  const [video, setVideo] = useState(null);         // notes: the chosen video file
  const [sent, setSent] = useState(null);           // upload progress, 0 to 100
  const uploaded = useRef({});                      // a video that arrived: { file, path }, so a retry doesn't send it again
  const videoInput = useRef(null);
  const [tags, setTags] = useState([]);
  const [askPassword, setAskPassword] = useState(!savedPassword());
  const [quota, setQuota] = useState(null);
  const [link, setLink] = useState("");             // the website link being typed
  const [check, setCheck] = useState(null);         // is it already in Notion? (api/check.js)
  useDialog(ref, open, onClose);

  // Fresh form each time it opens
  useEffect(() => {
    if (!open) return;
    setErrors({});
    // Closed by accident (Esc, a tap outside)? Then it's still there.
    if (mode === "website" && draft.current) {
      titleRef.current?.focus();
      return;
    }
    draft.current = false;
    form.current.reset();
    setPicking(false);
    setPicked(null);
    setVideo(null);
    uploaded.current = {};
    setTags([]);
    setLink("");
    setAskPassword(!savedPassword());
    if (mode === "website") {
      // Start with the category you're looking at
      setTypes(pickable.includes(activeCategory) ? [activeCategory.name] : []);
      (hasMouse() ? form.current.url : titleRef.current).focus();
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

  // After a failed send, go to the first field that needs fixing
  useEffect(() => {
    if (failed) form.current.querySelector('[aria-invalid="true"]')?.focus();
  }, [failed]);
  const clearError = (name) => setErrors((all) => (all[name] || all.form ? { ...all, [name]: undefined, form: undefined } : all));
  const cancel = () => { draft.current = false; onClose(); };

  const images = mode === "archive" && archiveTab.images;
  const t = mode === "archive"
    ? { ...TEXT.archive, title: `Add to ${archiveTab.name}`, done: `Saved to ${archiveTab.name}` }
    : TEXT[mode];

  const onSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (duplicate) return setFailed((n) => n + 1);   // the message is already under the link
    const data = Object.fromEntries(new FormData(form.current));
    if (mode === "website") {
      data.types = types;
      const problems = checkWebsite(data);
      if (Object.keys(problems).length) {
        if (problems.types) setPicking(true);
        setErrors(problems);
        return setFailed((n) => n + 1);
      }
    }
    setBusy(true);
    setErrors({});
    try {
      if (mode === "archive") {
        const title = (data.archiveTitle || "").trim();
        const url = normalizeUrl(data.archiveUrl);
        const description = (data.archiveDescription || "").trim();
        if (archiveTab.notes && !title) throw new FieldError("archiveTitle", "Add a name.");
        if (images && !picked) throw new FieldError("image", "Choose an image.");
        if (!images && !title && !url) throw new FieldError("archiveTitle", "Add a title or a link.");
        const tab = archiveTab === activeCategory.tabs[0] ? "" : archiveTab.name;
        try {
          if (video && uploaded.current.file !== video) {
            setSent(0);
            uploaded.current = { file: video, path: await uploadVideo(archivePin, video, setSent) };
          }
          onArchived(await (images
            ? addImageToArchive(archivePin, picked?.file, { title, tab })
            : addToArchive(archivePin, { title, url, description, tab, video: video ? uploaded.current.path : "" })));
        } catch (err) {
          if (err instanceof PinError) onPinChanged();
          throw err;
        }
      } else if (mode === "upload") {
        onUploaded(await uploadImage(picked?.file, data.password || savedPassword(), tagsFrom(data.tags || ""), () => setAskPassword(true)));
      } else {
        await submitWebsite(data, picked?.file);
      }
      draft.current = false;
      onClose();
      toast(t.done);
    } catch (err) {
      // The folder locked itself during a long upload: nobody sees the form
      if (!ref.current?.open) toast(`Not saved: ${err.message || "something went wrong"}`, { error: true });
      setErrors({ [err.field || "form"]: err.message || "Something went wrong. Please try again." });
      if (err.field) setFailed((n) => n + 1);
    } finally {
      setBusy(false);
      setSent(null);
    }
  };

  return (
    <dialog className="dialog" ref={ref} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <form
        ref={form}
        data-grow
        noValidate
        onSubmit={onSubmit}
        onInput={(e) => { draft.current = mode === "website"; clearError(e.target.name || "image"); }}
      >
        <div className="sheet-head">
          <h3 tabIndex={-1} ref={titleRef}>{t.title}</h3>
        </div>

        <div className="dialog-body sheet-body">
          <p className="form-message" role="alert">{errors.form}</p>

          {(mode === "upload" || images) && (
            <FormField label="Image" error={errors.image}>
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

          <div className="rows">
            {mode === "upload" && (
              <>
                <FormField className="row" label="Tags" hint="Separate tags with commas">
                  <input
                    type="text"
                    name="tags"
                    placeholder="Optional"
                    autoComplete="off"
                    onChange={(e) => setTags(tagsFrom(e.target.value))}
                  />
                </FormField>
                {tags.length > 0 && <div className="tag-list" aria-live="polite">{tags.map((tag) => <span className="tag" key={tag}>{tag}</span>)}</div>}
                {/* Only asked once; the browser remembers it afterwards */}
                {askPassword && (
                  <FormField className="row" label="Password" error={errors.password} hint="Asked once; this browser remembers it">
                    <input type="password" name="password" autoComplete="current-password" aria-required="true" />
                  </FormField>
                )}
              </>
            )}

            {/* Both optional, with no markers or hints (as asked) */}
            {mode === "archive" && (
              <FormField className="row" label={archiveTab.notes ? "Name" : "Title"} error={errors.archiveTitle}>
                <input name="archiveTitle" type="text" maxLength={200} autoComplete="off" />
              </FormField>
            )}
            {mode === "archive" && archiveTab.notes && (
              <FormField className="row" label="Description">
                <textarea name="archiveDescription" rows={4} maxLength={2000} />
              </FormField>
            )}
            {mode === "archive" && archiveTab.notes && (
              <FormField
                className="row" label="Video" error={errors.video}
                hint={sent !== null ? (sent < 100 ? `Uploading ${sent}%. Keep this page open.` : "Saving…") : video ? `${Math.max(0.1, video.size / 1024 / 1024).toFixed(1)} MB` : undefined}
              >
                {(control) => (
                  <div className="row-image">
                    <span className={video ? undefined : "row-empty"}>{video ? video.name : `Optional, up to ${MAX_VIDEO_MB} MB`}</span>
                    {video ? (
                      <button
                        type="button" className="icon-btn" aria-label="Remove video" disabled={busy}
                        onClick={() => { setVideo(null); videoInput.current.value = ""; }}
                      >
                        <Icon name="x" />
                      </button>
                    ) : (
                      <button {...control} type="button" className="row-upload" aria-label="Choose a video" onClick={() => { onPicking(true); videoInput.current.click(); }}>
                        <Icon name="upload" /> Upload
                      </button>
                    )}
                    <input
                      ref={videoInput} type="file" accept={VIDEO_TYPES} hidden
                      onChange={(e) => {
                        onPicking(false);
                        const file = e.target.files[0];
                        if (!file) return;          // closed without choosing
                        const problem = videoProblem(file);
                        setVideo(problem ? null : file);
                        if (problem) e.target.value = "";
                        setErrors((all) => ({ ...all, video: problem || undefined }));
                      }}
                    />
                  </div>
                )}
              </FormField>
            )}
            {mode === "archive" && !archiveTab.notes && !images && (
              <FormField className="row" label="URL">
                <input name="archiveUrl" type="url" inputMode="url" maxLength={1000} autoComplete="off" />
              </FormField>
            )}

            {mode === "website" && (
              <>
                <FormField
                  className="row"
                  label="Link"
                  error={errors.url || (duplicate ? check.message : undefined)}
                  success={check?.status === "new" && !check.sameSite ? "Not in the library yet" : undefined}
                  hint={checkHint(check)}
                >
                  <input
                    name="url" type="url" inputMode="url" placeholder="Optional" maxLength={500}
                    autoComplete="off" autoCapitalize="none" spellCheck={false}
                    onChange={(e) => setLink(e.target.value)}
                    onBlur={(e) => { const url = e.target.value.trim(); if (url && !looksLikeLink(url)) setErrors((all) => ({ ...all, url: BAD_LINK })); }}
                  />
                </FormField>
                <FormField className="row" label="Title" error={errors.title}>
                  <input name="title" type="text" maxLength={100} autoComplete="off" aria-required="true" />
                </FormField>
                {/* The counter appears near the limit (styles.css) */}
                <FormField className="row" label="Description" error={errors.description} maxLength={MAX_DESCRIPTION}>
                  <textarea name="description" rows={2} aria-required="true" />
                </FormField>
                <FormField className="row row-types" label="Categories" error={errors.types}>
                  {(control) => (
                    <>
                      <button
                        id={control.id}
                        type="button"
                        className="row-button"
                        aria-label={`Categories: ${types.join(", ") || "none chosen"}`}
                        aria-describedby={control["aria-describedby"]}
                        aria-invalid={control["aria-invalid"]}
                        aria-expanded={picking}
                        aria-controls="submit-types"
                        onClick={() => setPicking(!picking)}
                      >
                        <span>{types.join(", ") || "Choose"}</span>
                        <Icon name="chevron-down" />
                      </button>
                      <div className="picks" id="submit-types" role="group" aria-label="Categories" hidden={!picking}>
                        {pickable.map(({ id, name }) => (
                          <label className="pick" key={id}>
                            {/* "switch" makes iPhones tick when it's tapped */}
                            <input
                              type="checkbox" switch="" name="types" value={name}
                              checked={types.includes(name)}
                              onChange={(e) => {
                                const on = e.target.checked;
                                setTypes((all) => pickable.map((cat) => cat.name).filter((n) => (n === name ? on : all.includes(n))));
                              }}
                            />
                            <Icon name="check" />
                            {name}
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </FormField>
                {/* The quota note shows only when screenshots are running low */}
                <FormField className="row" label="Image" error={errors.thumbnail} hint={link.trim() && !picked ? (quota?.low ? quotaText(quota) : "Leave empty for an automatic screenshot") : undefined}>
                  {(control) => (
                    <div className="row-image">
                      {picked ? (
                        <>
                          <img src={picked.url} alt="" />
                          <span>{picked.file.name}</span>
                          <button
                            type="button" className="icon-btn" aria-label="Remove image"
                            onClick={() => { setPicked(null); fileInput.current.value = ""; clearError("thumbnail"); }}
                          >
                            <Icon name="x" />
                          </button>
                        </>
                      ) : (
                        <>
                          <input
                            {...control} name="thumbnail" type="url" inputMode="url" placeholder={hasMouse() ? "Optional, paste a link" : "Optional"} maxLength={500}
                            autoComplete="off" autoCapitalize="none" spellCheck={false}
                          />
                          <button type="button" className="row-upload" onClick={() => fileInput.current.click()}>
                            <Icon name="upload" /> Upload
                          </button>
                        </>
                      )}
                      <input
                        ref={fileInput} type="file" accept="image/*" hidden
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (!file) return;          // closed without choosing
                          setPicked({ file, url: URL.createObjectURL(file) });
                          draft.current = true;
                          clearError("thumbnail");
                        }}
                      />
                    </div>
                  )}
                </FormField>
              </>
            )}
          </div>

          {mode === "website" && (
            /* Spam trap: hidden from people, bots tend to fill it in */
            <label className="trap" aria-hidden="true">
              Company <input name="company" type="text" tabIndex={-1} autoComplete="off" />
            </label>
          )}

          {mode === "website" && <p className="dialog-note">Submissions are reviewed before they appear on the site.</p>}
          {mode === "upload" && <p className="dialog-note">Images are shrunk before uploading and appear in the gallery right away.</p>}
          {images && <p className="dialog-note">The image is saved exactly as it is, up to {MAX_IMAGE_MB} MB.</p>}
        </div>

        <div className="dialog-actions sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={cancel}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy} aria-label={busy ? t.busy : undefined}>
            {busy ? <span className="spinner" aria-hidden="true" /> : t.send}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function checkHint(check) {
  if (check?.status === "checking") return "Checking if it's already here…";
  if (check?.status !== "new") return undefined;
  if (!check.sameSite) return undefined;   // shown in green instead
  return `This page is new, but ${check.sameSite} other page${check.sameSite === 1 ? "" : "s"} from this website ${check.sameSite === 1 ? "is" : "are"} already here`;
}

const pickable = allCategories.filter((cat) => !isGallery(cat) && !isLocked(cat));

const MAX_DESCRIPTION = 300;
const BAD_LINK = "That doesn't look like a link. Try something like example.com";
const looksLikeLink = (text) => !/\s/.test(text.trim()) && /\.[^.]{2,}$/.test(domainOf(normalizeUrl(text)));

// What still needs fixing, by field. Link and image are optional; without a
// link it becomes a note (listed under "More").
function checkWebsite(data) {
  const problems = {};
  if (data.url.trim() && !looksLikeLink(data.url)) problems.url = BAD_LINK;
  if (!data.title.trim()) problems.title = "Add a title.";
  if (!data.description.trim()) problems.description = "Add a short description.";
  else if (data.description.length > MAX_DESCRIPTION) problems.description = `Keep it under ${MAX_DESCRIPTION} characters.`;
  if (!data.types.length) problems.types = "Pick at least one category.";
  if (data.thumbnail?.trim() && !looksLikeLink(data.thumbnail)) problems.thumbnail = BAD_LINK;
  return problems;
}

async function submitWebsite(data, file) {
  if (file) {
    data.image = await shrinkImage(file).catch((err) => { throw new FieldError("thumbnail", err.message); });
  }
  data.url = normalizeUrl(data.url);
  data.thumbnail = normalizeUrl(data.thumbnail);   // not there when a file was picked
  const res = await fetch("/api/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 409) throw new FieldError("url", reply.error);   // already here
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
}

async function uploadImage(file, password, tags, onWrongPassword) {
  if (!file) throw new FieldError("image", "Choose an image.");
  if (!password) throw new FieldError("password", "Enter your password.");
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
    throw new FieldError("password", "That password isn't right.");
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
