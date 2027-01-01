/*
  ============================================================
  GET /api/recapture — catch up on missing screenshots (daily).
  ============================================================
  Vercel runs this once a day (see "crons" in vercel.json). It finds
  published cards with an empty "thumbnail" — e.g. ones that came in
  while the daily screenshot limit was used up — and captures them,
  one at a time, until it runs out of time. Blocked websites get their
  social preview image. Ones without any picture rest for a month
  (lib/tried.js), so they don't use up the daily limit.

  Protected by the CRON_SECRET Environment Variable: Vercel sends it
  automatically with each scheduled run, so others can't trigger it.
*/

import { fetchRowsWithoutThumbnail } from "../lib/notion.js";
import { readSkipped } from "../lib/skipped.js";
import { readTried, rememberTried } from "../lib/tried.js";
import { makeThumbnail, NoPictureError, settings, QuotaError } from "../lib/thumbnails.js";

// Stop starting new screenshots after this long (the function may run 60s)
const TIME_BUDGET_MS = 45 * 1000;

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const started = Date.now();
  const env = settings();
  const results = [];
  const failed = [];

  try {
    const [all, skipped, tried] = await Promise.all([
      fetchRowsWithoutThumbnail({ token: env.notion.token, databaseId: process.env.NOTION_DATABASE_ID }),
      readSkipped(env.github).catch(() => []),
      readTried(env.github),
    ]);
    // New websites first; then the ones your computer couldn't photograph
    const rows = all.filter((r) => r.row.oldScreenshotUrl || !tried.has(r.id))
      .sort((a, b) => skipped.includes(a.id) - skipped.includes(b.id));

    for (const { id, row } of rows) {
      if (Date.now() - started > TIME_BUDGET_MS) {
        results.push({ title: row.title, result: "skipped (out of time, next run)" });
        continue;
      }
      try {
        // No use photographing the skipped ones: only look for a preview image
        await makeThumbnail(env, id, row, { screenshot: !skipped.includes(id) });
        results.push({ title: row.title, result: "captured" });
      } catch (err) {
        if (err instanceof QuotaError) {
          // Keep going: a preview image read from the page itself is still free
          results.push({ title: row.title, result: "waiting (limit reached, next run)" });
          continue;
        }
        console.error(err);
        const none = err instanceof NoPictureError;
        if (none) failed.push(id);
        results.push({ title: row.title, result: none ? "no picture found" : "failed (next run)" });
      }
    }

    await rememberTried(env.github, failed).catch((e) => console.error(e));
    res.status(200).json({ missing: all.length, tried: rows.length, results });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Recapture failed" });
  }
}
