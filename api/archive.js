/*
  ============================================================
  /api/archive — the private "_archive" folder, behind a 6-digit PIN.
  ============================================================
  GET   → the archive's cards
  POST  → add one: { title, url } (both optional, but not both empty)

  Every request must send the PIN in the "X-Archive-Pin" header. It's
  checked against the ARCHIVE_PIN Environment Variable in Vercel (6 digits)
  — never put the PIN itself in the code, this repo is public.

  Archive rows are Notion rows tagged "_archive" (ARCHIVE_TAG in
  lib/notion.js). They're never sent by /api/cards or saved in
  data/cms.json, so only someone with the PIN can see them.
*/

import { timingSafeEqual } from "node:crypto";
import { fetchPublishedCards, createArchiveRow } from "../lib/notion.js";

// Length limits (characters)
const LIMITS = { title: 200, url: 1000 };

// A wrong PIN waits this long before answering, to slow down guessing
const WRONG_PIN_DELAY_MS = 1500;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Use GET or POST" });
  }

  const pin = String(process.env.ARCHIVE_PIN || "");
  if (!/^\d{6}$/.test(pin)) {
    return res.status(500).json({ error: "The archive isn't set up (ARCHIVE_PIN missing)" });
  }
  if (!sameText(String(req.headers["x-archive-pin"] || ""), pin)) {
    await new Promise((r) => setTimeout(r, WRONG_PIN_DELAY_MS));
    return res.status(401).json({ error: "Wrong PIN" });
  }

  const notion = { token: process.env.NOTION_TOKEN, databaseId: process.env.NOTION_DATABASE_ID };

  try {
    if (req.method === "GET") {
      const cards = await fetchPublishedCards(notion, { archived: true });
      return res.status(200).json({ cards });
    }

    const body = typeof req.body === "object" && req.body ? req.body : {};
    const title = String(body.title || "").trim();
    const url = String(body.url || "").trim();
    if (!title && !url) return res.status(400).json({ error: "Add a title or a link." });
    if (url && !isWebLink(url)) return res.status(400).json({ error: "That link doesn't look right." });
    if (title.length > LIMITS.title || url.length > LIMITS.url) return res.status(400).json({ error: "That's too long." });

    const card = await createArchiveRow(notion, { title, url });
    res.status(200).json({ ok: true, card });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Something went wrong. Please try again." });
  }
}

function isWebLink(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// Compare secrets without leaking how many characters matched
function sameText(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
