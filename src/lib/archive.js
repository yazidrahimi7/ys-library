/*
  _archive API calls (see api/archive.js). The PIN goes in a header;
  the rows only ever live in the page's memory.
*/
import { prepareCard, submitErrorFor } from "./cards.js";

export class PinError extends Error {}

export async function fetchArchive(pin) {
  const res = await fetch("/api/archive", { headers: { "X-Archive-Pin": pin } });
  const reply = await res.json().catch(() => ({}));
  if (res.status === 401) throw new PinError("Wrong PIN. Try again.");
  if (!res.ok) throw new Error(reply.error || submitErrorFor(res.status));
  return (reply.cards || []).map(prepareCard);
}

export async function addToArchive(pin, { title, url }) {
  const res = await fetch("/api/archive", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Archive-Pin": pin },
    body: JSON.stringify({ title, url }),
  });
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
