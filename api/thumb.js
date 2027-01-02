/*
  ============================================================
  GET /api/thumb?id=<notion row id> — image for a card with no thumbnail.
  ============================================================
  The site only calls this for cards whose "thumbnail" is empty. It makes
  a screenshot, saves it, and writes its link into Notion (see
  lib/thumbnails.js). From then on the card loads the image straight
  from that link, so each website is captured only once.

  If today's screenshots are used up, it answers right away without
  trying, and the card shows a grey box until a later visit (or the
  daily api/recapture.js run) succeeds.

  Needs Environment Variables: NOTION_TOKEN, NOTION_DATABASE_ID,
  GITHUB_TOKEN, GITHUB_ASSETS_REPO.
*/

import { fetchRow } from "../lib/notion.js";
import { readSkipped } from "../lib/skipped.js";
import { readTried, rememberTried } from "../lib/tried.js";
import { makeThumbnail, NoPictureError, settings, QuotaError } from "../lib/thumbnails.js";

export default async function handler(req, res) {
  const id = String(req.query.id || "");
  const env = settings();
  const databaseId = String(process.env.NOTION_DATABASE_ID || "").replace(/-/g, "");

  // Only Notion page ids are accepted
  if (!/^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i.test(id)) {
    return fail(res, 400, "Bad id");
  }
  // Check settings first, so a screenshot isn't captured just to be thrown away
  if (!env.github.token || !env.github.repo) {
    console.error("Missing GITHUB_TOKEN or GITHUB_ASSETS_REPO");
    return fail(res, 500, "Image storage isn't set up");
  }

  try {
    const row = await fetchRow(env.notion, id);

    // Only published cards from our own database
    // (never private _archive rows: screenshots go in a public repo)
    if (row.databaseId !== databaseId || !row.published || row.archived || !(row.url || row.oldScreenshotUrl)) {
      return fail(res, 404, "Not found");
    }

    // Already has an image link (set by you, or saved earlier) → go there
    if (row.thumbnail) {
      res.setHeader("Cache-Control", "public, s-maxage=300");
      return res.redirect(302, row.thumbnail);
    }

    // No picture found lately: answer at once instead of trying on every visit.
    // `skipped` ones can't be photographed: only look for a social preview image.
    const [skipped, tried] = row.oldScreenshotUrl ? [[], null]
      : await Promise.all([readSkipped(env.github).catch(() => []), readTried(env.github)]);
    if (tried?.has(id)) {
      res.setHeader("Cache-Control", "public, s-maxage=600");
      return res.status(404).json({ error: "No picture for this website" });
    }

    const { image } = await makeThumbnail(env, id, row, { screenshot: !skipped.includes(id) }).catch(async (err) => {
      if (err instanceof NoPictureError) await rememberTried(env.github, [id]).catch((e) => console.error(e));
      throw err;
    });

    // Short cache: the card will use the GitHub link from now on anyway
    res.setHeader("Content-Type", image.contentType);
    res.setHeader("Cache-Control", "public, s-maxage=300");
    res.status(200).send(Buffer.from(image.bytes));
  } catch (err) {
    if (err instanceof QuotaError) return fail(res, 503, "Screenshot limit reached, try later");
    console.error(err);
    fail(res, 502, "Could not load image");
  }
}

// Errors aren't cached, so the next visit tries again
function fail(res, status, message) {
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json({ error: message });
}
