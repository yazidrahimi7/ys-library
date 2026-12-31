/*
  Removing a card (see api/card.js). It asks for the same password as
  uploads, which this browser remembers after it works once.
*/
import { savedPassword, savePassword, submitErrorFor } from "./cards.js";

export class PasswordError extends Error {}

export const removeCard = (id, password) => send("DELETE", id, password);
export const restoreCard = (id) => send("POST", id);

async function send(method, id, password = savedPassword()) {
  const res = await fetch(`/api/card?id=${encodeURIComponent(id)}`, {
    method,
    headers: { "X-Upload-Password": password },
  });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) {
    savePassword("");   // forget a wrong password and ask again
    throw new PasswordError("That password isn't right.");
  }
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  savePassword(password);
}

/* The live card list is cached for about a minute, so a card you just removed
   could come back if you reload. Remember it here for a few minutes. */
const KEY = "removedCards";
const REMEMBER_MS = 10 * 60 * 1000;

function read() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY)) || {};
    return Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < REMEMBER_MS));
  } catch { return {}; }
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
