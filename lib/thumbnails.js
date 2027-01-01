/*
  ============================================================
  THUMBNAILS — give a card without an image its screenshot.
  ============================================================
  Used by api/thumb.js (when a visitor sees the card) and
  api/recapture.js (daily, for cards still missing an image).

    1. Skip if today's screenshots are used up (see lib/quota.js).
    2. Capture the website (or reuse an old screenshot from Notion). If that
       fails, use the website's social preview image (see lib/preview.js).
    3. Save it in the GitHub assets repo.
    4. Write its link into the row's "thumbnail" column in Notion.
*/

import { setThumbnail } from "./notion.js";
import { captureScreenshot, downloadImage, getLatestQuota, NEARLY_EMPTY_BYTES, QuotaError } from "./screenshot.js";
import { getPreviewImage } from "./preview.js";
import { saveImageToGitHub } from "./github.js";
import { readQuota, saveQuota } from "./quota.js";

export { QuotaError };

// The settings each step needs, from Vercel's Environment Variables
export function settings() {
  return {
    notion: { token: process.env.NOTION_TOKEN },
    github: { token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_ASSETS_REPO },
  };
}

// Returns { image, link }. Throws QuotaError when no screenshots are left.
export async function makeThumbnail({ notion, github }, pageId, row) {
  let image;
  if (row.oldScreenshotUrl) {
    image = await downloadImage(row.oldScreenshotUrl);   // no screenshot needed
  } else {
    ({ image } = await photograph(github, row.url));
  }

  const link = await saveImageToGitHub(github, fileName(row.url), image);
  await setThumbnail(notion, pageId, link);
  return { image, link };
}

// A screenshot of the website or, when that fails, its social preview image.
// Returns { image, kind: "screenshot" | "preview" }. Throws if neither works.
export async function photograph(github, url, { fresh = false } = {}) {
  let problem;
  if ((await readQuota(github)).out) {
    problem = new QuotaError("Daily screenshot limit reached");
  } else {
    try {
      const image = await captureScreenshot(url, { fresh });
      if (image.bytes.length >= NEARLY_EMPTY_BYTES) return { image, kind: "screenshot" };
      problem = new Error("The picture came out empty");
    } catch (err) {
      problem = err;
    } finally {
      await rememberQuota(github);   // even if the capture failed
    }
  }
  const image = await findPreview(github, url, { service: !(problem instanceof QuotaError), sameSite: true }).catch(() => null);
  if (image) return { image, kind: "preview" };
  throw problem;
}

// getPreviewImage, and remember what's left of the daily limit
export async function findPreview(github, url, options) {
  try {
    return await getPreviewImage(url, options);
  } finally {
    if (options.service) await rememberQuota(github);
  }
}

async function rememberQuota(github) {
  const latest = getLatestQuota();
  if (latest) await saveQuota(github, latest).catch((e) => console.error(e));
}

// e.g. "fast-com" from https://www.fast.com
export function fileName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  } catch {
    return "site";
  }
}
