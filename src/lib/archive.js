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

// Sends the image file untouched: no shrinking, no converting
export function addImageToArchive(pin, file, { title, tab }) {
  if (!file) throw new Error("Please choose an image.");
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
    throw new Error(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB. The largest that can be saved as it is: ${MAX_IMAGE_MB} MB.`);
  }
  return send(pin, {
    "Content-Type": "application/octet-stream",
    "X-Tab": encodeURIComponent(tab),
    "X-Title": encodeURIComponent(title),
  }, file);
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
