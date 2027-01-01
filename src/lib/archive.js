/*
  _archive API calls and tabs (see api/archive.js). The PIN goes in a header;
  the rows only ever live in the page's memory.
*/
import { hasTag, prepareCard, submitErrorFor } from "./cards.js";

// The rows of one tab (see `tabs` in src/config.js). The first tab has every
// row that isn't tagged with one of the others.
export function rowsInTab(rows, tabs, tab) {
  if (tab !== tabs[0]) return rows.filter((r) => hasTag(r, tab.name));
  return rows.filter((r) => !tabs.slice(1).some((t) => hasTag(r, t.name)));
}

export class PinError extends Error {}

export async function fetchArchive(pin) {
  const res = await fetch("/api/archive", { headers: { "X-Archive-Pin": pin } });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) throw new PinError("Wrong PIN. Try again.");
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  return (reply.cards || []).map(prepareCard);
}

export const MAX_IMAGE_MB = 4.4;   // same as MAX_IMAGE_BYTES in api/archive.js
export const IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/gif,image/avif";

export function addToArchive(pin, row) {
  return send(pin, { "Content-Type": "application/json" }, JSON.stringify(row));
}

// Sends the image file untouched (no shrinking, no converting), followed by a
// small copy that the grid shows, so the page opens fast
export async function addImageToArchive(pin, file, { title, tab }) {
  if (!file) throw new Error("Please choose an image.");
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
    throw new Error(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB. The largest that can be saved as it is: ${MAX_IMAGE_MB} MB.`);
  }
  const preview = await makePreview(file).catch(() => null);
  return send(pin, {
    "Content-Type": "application/octet-stream",
    "X-Preview": String(preview?.size || 0),
    "X-Tab": encodeURIComponent(tab),
    "X-Title": encodeURIComponent(title),
  }, preview ? new Blob([file, preview]) : file);
}

// A JPEG at most 640px wide and 90 KB (so image + preview still fit in one
// request). null when the image is already that small.
const PREVIEW = { width: 640, height: 1920, bytes: 90 * 1024 };
async function makePreview(file) {
  if (file.size <= PREVIEW.bytes) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, PREVIEW.width / img.naturalWidth, PREVIEW.height / img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#121715";   // behind see-through images, like the page
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.6, 0.4]) {
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
      if (blob && blob.size <= PREVIEW.bytes) return blob;
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function send(pin, headers, body) {
  const res = await fetch("/api/archive", { method: "POST", headers: { ...headers, "X-Archive-Pin": pin }, body });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) throw new PinError("The PIN has changed. Close this and open the folder again.");
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  return prepareCard(reply.card);
}

// Unticks "Published" in Notion (the row isn't erased)
export async function deleteFromArchive(pin, id) {
  const res = await fetch(`/api/archive?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "X-Archive-Pin": pin },
  });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
}
