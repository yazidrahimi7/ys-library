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

export const MAX_VIDEO_MB = 100;   // same as MAX_VIDEO_MB in lib/videos.js
export const VIDEO_TYPES = "video/mp4,video/quicktime,video/webm";

// "" when the video can be uploaded, otherwise what's wrong with it
export function videoProblem(file) {
  if (!VIDEO_TYPES.split(",").includes(file.type)) return "Please choose an MP4, MOV or WebM video.";
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) return `That video is ${Math.ceil(file.size / 1024 / 1024)} MB. The largest is ${MAX_VIDEO_MB} MB.`;
  return "";
}

// Sends a video straight to the private store (see lib/videos.js) and returns
// its path, to save with the note. onProgress gets 0 to 100.
export async function uploadVideo(pin, file, onProgress) {
  const { path, uploadUrl } = await post(pin, { "Content-Type": "application/json" }, JSON.stringify({ startVideo: { type: file.type, size: file.size } }));
  await new Promise((done, fail) => {
    const xhr = new XMLHttpRequest();   // fetch can't report upload progress
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.setRequestHeader("x-vercel-blob-access", "private");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.floor((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? done() : fail(new Error("The video couldn't be uploaded. Please try again.")));
    xhr.onerror = () => fail(new Error("The upload stopped. Check your connection and try again."));
    xhr.send(file);
  });
  return path;
}

const send = async (pin, headers, body) => prepareCard((await post(pin, headers, body)).card);

async function post(pin, headers, body) {
  const res = await fetch("/api/archive", { method: "POST", headers: { ...headers, "X-Archive-Pin": pin }, body });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) throw new PinError("The PIN has changed. Close this and open the folder again.");
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  return reply;
}

// Unticks "Published" in Notion (the row isn't erased, but its video is).
// → { videoLeft: true } when the video couldn't be erased
export async function deleteFromArchive(pin, id) {
  const res = await fetch(`/api/archive?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "X-Archive-Pin": pin },
  });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  return reply;
}
