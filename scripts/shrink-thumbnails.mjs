/*
  ============================================================
  SHRINK OLD SCREENSHOTS → WebP   (one-time, run on your computer)
  ============================================================
  Older automatic screenshots were saved as 2880×1800 PNGs (0.1–2.5 MB
  each). New ones are 1440×900 WebP (~30–80 KB, see lib/screenshot.js).
  This converts the old ones, without using any screenshot allowance:

    1. finds published cards whose "thumbnail" is a PNG in thumbnails/
       of the assets repo,
    2. downloads it, shrinks it to 1440px wide WebP,
    3. saves the new file in the assets repo (the old PNG stays there),
    4. puts the new link in the card's "thumbnail" column in Notion.

  Try it first without changing anything:
      npm run shrink -- --dry-run
  Then for real:
      npm run shrink
  Safe to stop and run again: converted cards are skipped.

  Needs in .env: NOTION_TOKEN, NOTION_DATABASE_ID, GITHUB_TOKEN,
  GITHUB_ASSETS_REPO (the token: "Contents: Read and write" on the
  assets repo only). Needs the image tool sharp, installed once with
      npm install --no-save sharp
  (it stays out of package.json, so the website itself still has no packages).
*/

import { fetchPublishedCards, setThumbnail } from "../lib/notion.js";
import { saveImageToGitHub } from "../lib/github.js";

const WIDTH = 1440;
const QUALITY = 80;
const dryRun = process.argv.includes("--dry-run");

let sharp;
try {
  sharp = (await import("sharp")).default;
} catch {
  console.error("Missing the image tool. Install it once with:  npm install --no-save sharp");
  process.exit(1);
}

const notion = { token: process.env.NOTION_TOKEN, databaseId: process.env.NOTION_DATABASE_ID };
const github = { token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_ASSETS_REPO };
if (!notion.token || !notion.databaseId) fail("Missing NOTION_TOKEN or NOTION_DATABASE_ID in .env");
if (!dryRun && (!github.token || !github.repo)) fail("Missing GITHUB_TOKEN or GITHUB_ASSETS_REPO in .env");

// Only automatic screenshots in thumbnails/ of the assets repo, still PNG
const isOldScreenshot = (link) =>
  /^https:\/\/cdn\.jsdelivr\.net\/gh\/[^/]+\/[^/@]+@[0-9a-f]+\/thumbnails\/[^/]+\.png$/i.test(link || "");

const cards = (await fetchPublishedCards(notion)).filter((c) => isOldScreenshot(c.thumbnail));
console.log(`${cards.length} old PNG screenshot${cards.length === 1 ? "" : "s"} to convert${dryRun ? " (dry run: nothing is saved)" : ""}\n`);

let before = 0, after = 0, done = 0, failed = 0;
for (const [i, card] of cards.entries()) {
  const label = `[${i + 1}/${cards.length}] ${card.title}`;
  try {
    const res = await fetch(card.thumbnail);
    if (!res.ok) throw new Error(`download ${res.status}`);
    const png = Buffer.from(await res.arrayBuffer());
    const webp = await sharp(png)
      .resize({ width: WIDTH, withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toBuffer();

    before += png.length;
    after += webp.length;
    const sizes = `${kb(png.length)} → ${kb(webp.length)}`;

    if (dryRun) {
      console.log(`${label}: ${sizes}`);
    } else {
      // Same name as before, e.g. "apple-com" (saveImageToGitHub adds a new timestamp)
      const name = card.thumbnail.split("/").pop().replace(/(-\d{14})?\.png$/i, "");
      const link = await saveImageToGitHub(github, name, { bytes: webp, contentType: "image/webp" });
      await setThumbnail(notion, card.id, link);
      console.log(`${label}: ${sizes}  ✓`);
      await new Promise((r) => setTimeout(r, 400));   // go easy on GitHub's limits
    }
    done++;
  } catch (err) {
    failed++;
    console.error(`${label}: FAILED (${err.message}) — left as it was`);
  }
}

console.log(`\n${done} converted${failed ? `, ${failed} failed (run again to retry)` : ""}.`);
if (done) console.log(`Total: ${mb(before)} → ${mb(after)} (${Math.round((1 - after / before) * 100)}% smaller)`);

function kb(n) { return `${Math.round(n / 1024)} KB`; }
function mb(n) { return `${(n / 1024 / 1024).toFixed(1)} MB`; }
function fail(message) { console.error(message); process.exit(1); }
