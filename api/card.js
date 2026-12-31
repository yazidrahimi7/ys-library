/*
  ============================================================
  /api/card?id=<id> — remove a card from the site, or bring it back.
  ============================================================
  DELETE → adds the "delete" tag in Notion and unticks "Published"
  POST   → undo: takes the "delete" tag off and ticks "Published"

  Nothing is erased: the row stays in Notion, so you can filter by the
  "delete" tag there and empty it whenever you like.

  Only for you: the request must send your password (the UPLOAD_PASSWORD
  Environment Variable in Vercel) in the "X-Upload-Password" header.
*/

import { timingSafeEqual } from "node:crypto";
import { DELETE_TAG, fetchRow, setRemoved } from "../lib/notion.js";

// A wrong password waits this long before answering, to slow down guessing
const WRONG_PASSWORD_DELAY_MS = 1500;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["DELETE", "POST"].includes(req.method)) {
    res.setHeader("Allow", "DELETE, POST");
    return res.status(405).json({ error: "Use DELETE or POST" });
  }

  const password = process.env.UPLOAD_PASSWORD;
  if (!password) return res.status(500).json({ error: "Deleting isn't set up (UPLOAD_PASSWORD missing)" });
  if (!sameText(String(req.headers["x-upload-password"] || ""), password)) {
    await new Promise((r) => setTimeout(r, WRONG_PASSWORD_DELAY_MS));
    return res.status(401).json({ error: "Wrong password" });
  }

  const id = String(req.query.id || "");
  if (!/^[0-9a-f-]{32,36}$/i.test(id)) return res.status(400).json({ error: "Unknown card" });

  const notion = { token: process.env.NOTION_TOKEN };
  const databaseId = (process.env.NOTION_DATABASE_ID || "").replace(/-/g, "");
  const removing = req.method === "DELETE";

  try {
    const row = await fetchRow(notion, id);
    // Only cards from this database that the site shows (never _archive rows);
    // undo only works on cards that were removed here
    const allowed = removing ? row.published : row.types.some((t) => t.toLowerCase() === DELETE_TAG);
    if (row.databaseId !== databaseId || row.archived || !allowed) {
      return res.status(404).json({ error: "That card isn't on the site anymore." });
    }
    await setRemoved(notion, id, row.types, removing);
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Could not change this card in Notion. Please try again." });
  }
}

// Compare secrets without leaking how many characters matched
function sameText(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
