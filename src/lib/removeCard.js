/*
  Changing a card from the right-click menu: remove it (see api/card.js) or
  take a new screenshot (see api/retake.js). It asks for the same password as
  uploads, which this browser remembers after it works once.
*/
import { savedPassword, savePassword, submitErrorFor } from "./cards.js";

export class PasswordError extends Error {}

export const removeCard = (id, password) => send("card", "DELETE", id, password);
export const restoreCard = (id) => send("card", "POST", id);
// `kind`: "screenshot", or "preview" for the website's social preview image.
// Answers { thumbnail, previous, kind }: the new picture's link, the old one,
// and which kind it became (a failed screenshot falls back to the preview)
export const newPicture = (id, kind, password) => send("retake", "POST", id, password, undefined, `&kind=${kind}`);
export const restoreScreenshot = (id, thumbnail) => send("retake", "PUT", id, undefined, { thumbnail });

async function send(api, method, id, password = savedPassword(), body, extra = "") {
  const res = await fetch(`/api/${api}?id=${encodeURIComponent(id)}${extra}`, {
    method,
    headers: { "X-Upload-Password": password, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) {
    savePassword("");   // forget a wrong password and ask again
    throw new PasswordError("That password isn't right.");
  }
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  savePassword(password);
  return reply;
}

/* The live card list is cached for about a minute, so a card you just removed
   could come back if you reload. Remember it here for a few minutes. */
const KEY = "removedCards";
const PICTURES_KEY = "retakenPictures";   // the same for new pictures: id → { at, thumbnail }
const REMEMBER_MS = 10 * 60 * 1000;

function read(key = KEY) {
  try {
    const all = JSON.parse(localStorage.getItem(key)) || {};
    return Object.fromEntries(Object.entries(all).filter(([, v]) => Date.now() - (v.at ?? v) < REMEMBER_MS));
  } catch { return {}; }
}
export function rememberPicture(id, thumbnail) {
  const all = { ...read(PICTURES_KEY), [id]: { at: Date.now(), thumbnail } };
  try { localStorage.setItem(PICTURES_KEY, JSON.stringify(all)); } catch {}
}
export function withNewPictures(cards) {
  const fresh = read(PICTURES_KEY);
  return cards.map((c) => (fresh[c.id] ? { ...c, thumbnail: fresh[c.id].thumbnail } : c));
}
export function rememberRemoved(id, removed) {
  const all = read();
  if (removed) all[id] = Date.now(); else delete all[id];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {}
}
export function withoutRemoved(cards) {
  const gone = read();
  return cards.filter((c) => !gone[c.id]);
}
