/*
  ============================================================
  /api/retake?id=<id> — get a new picture for a card.
  ============================================================
  POST → photographs the website again, saves the picture and puts its
         link in Notion. If the screenshot fails, it uses the website's
         social preview image. Answers { thumbnail, previous, kind }.
         With &kind=preview it goes straight for the social preview image.
  PUT  → undo: puts the link in the body ({ thumbnail }) back in Notion.

  The old picture is kept when the new one fails: the website is gone,
  there is no usable picture, or today's screenshots are used up.

  Only for you: needs your password, like api/card.js.
*/

import { fetchRow, setThumbnail } from "../lib/notion.js";
import { saveImageToGitHub } from "../lib/github.js";
import { passwordOk } from "../lib/password.js";
import { readQuota } from "../lib/quota.js";
import { fileName, findPreview, NoPictureError, photograph, QuotaError, settings } from "../lib/thumbnails.js";

// How long the website gets to answer before we try the screenshot anyway
const CHECK_MS = 8000;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["POST", "PUT"].includes(req.method)) {
    res.setHeader("Allow", "POST, PUT");
    return res.status(405).json({ error: "Use POST or PUT" });
  }
  if (!(await passwordOk(req, res))) return;

  const id = String(req.query.id || "");
  if (!/^[0-9a-f-]{32,36}$/i.test(id)) return res.status(400).json({ error: "Unknown card" });

  const { notion, github } = settings();
  const databaseId = String(process.env.NOTION_DATABASE_ID || "").replace(/-/g, "");

  try {
    const row = await fetchRow(notion, id);
    // Never private _archive rows: screenshots go in a public repo
    if (row.databaseId !== databaseId || !row.published || row.archived || !row.url) {
      return res.status(404).json({ error: "That card isn't on the site anymore." });
    }

    if (req.method === "PUT") {
      const link = String(req.body?.thumbnail || "");
      if (link && !/^https:\/\//i.test(link)) return res.status(400).json({ error: "That isn't a picture link." });
      await setThumbnail(notion, id, link || null);
      return res.status(200).json({ ok: true });
    }

    let image, kind = "preview";
    if (req.query.kind === "preview") {
      // You asked for this one, so it may come from wherever the link leads now
      const out = (await readQuota(github)).out;
      image = await findPreview(github, row.url, { service: !out });
      if (!image && out) throw new QuotaError();
      if (!image) return res.status(422).json({ error: "This website has no preview image we can use." });
    } else {
      if (await isGone(row.url)) {
        return res.status(422).json({ error: "The website is offline or the page is gone." });
      }
      try {
        ({ image, kind } = await photograph(github, row.url, { byHand: true }));
      } catch (err) {
        if (!(err instanceof NoPictureError)) throw err;
        console.error(err);
        return res.status(422).json({ error: "The website blocks screenshots and has no preview image." });
      }
    }

    const thumbnail = await saveImageToGitHub(github, fileName(row.url), image);
    await setThumbnail(notion, id, thumbnail);
    res.status(200).json({ ok: true, thumbnail, previous: row.thumbnail, kind });
  } catch (err) {
    if (err instanceof QuotaError) {
      return res.status(503).json({ error: "Today's free pictures are used up. Try again tomorrow." });
    }
    console.error(err);
    res.status(502).json({ error: "Something went wrong. Please try again." });
  }
}

// The screenshot service happily photographs "404" pages, so look first.
// Other answers (like 403) may only mean our server is blocked: try anyway.
async function isGone(url) {
  try {
    const site = await fetch(url, { signal: AbortSignal.timeout(CHECK_MS) });
    site.body?.cancel().catch(() => {});
    return site.status === 404 || site.status === 410;
  } catch (err) {
    return err?.cause?.code === "ENOTFOUND";   // the address doesn't exist anymore
  }
}
