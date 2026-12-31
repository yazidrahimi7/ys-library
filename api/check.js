/*
  ============================================================
  GET /api/check?url=… — is this website already in Notion?
  ============================================================
  The Submit form asks this while you type the link.
  Returns { status: "published" | "pending" | "new", message, sameSite }.
  It never looks at _archive rows, and never says what a pending row contains.
*/

import { checkLink, duplicateMessage } from "../lib/duplicates.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const url = typeof req.query.url === "string" ? req.query.url.trim() : "";
  if (!/^https?:\/\//i.test(url) || url.length > 500 || !URL.canParse(url)) {
    return res.status(400).json({ error: "Please enter a valid website link (https://…)." });
  }
  try {
    const found = await checkLink({ token: process.env.NOTION_TOKEN, databaseId: process.env.NOTION_DATABASE_ID }, url);
    res.status(200).json({ status: found.status, message: duplicateMessage(found), sameSite: found.sameSite });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Could not check this link." });
  }
}
