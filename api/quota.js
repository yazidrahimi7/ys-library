/*
  ============================================================
  GET /api/quota — how many free screenshots are left today.
  ============================================================
  Used by the Submit form to show a small warning when screenshots are
  running low or used up (see lib/quota.js).
  Returns { remaining, limit, resetAt, low, out, skipped }. `skipped`: cards that
  can't be photographed, for your reminder (src/lib/useScreenshotReminder.js).
*/

import { readQuota } from "../lib/quota.js";
import { readSkipped } from "../lib/skipped.js";

export default async function handler(req, res) {
  try {
    const github = { token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_ASSETS_REPO };
    const [quota, skipped] = await Promise.all([readQuota(github), readSkipped(github).catch(() => [])]);
    res.setHeader("Cache-Control", "public, s-maxage=60");
    res.status(200).json({ ...quota, skipped });
  } catch (err) {
    console.error(err);
    res.setHeader("Cache-Control", "no-store");
    res.status(502).json({ error: "Could not read screenshot quota" });
  }
}
