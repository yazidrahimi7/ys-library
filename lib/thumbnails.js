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
import { BusyError, captureScreenshot, downloadImage, getLatestQuota, NEARLY_EMPTY_BYTES, QuotaError } from "./screenshot.js";
import { getPreviewImage, readPage } from "./preview.js";
import { saveImageToGitHub } from "./github.js";
import { readQuota, saveQuota } from "./quota.js";

export { QuotaError };

// Thrown when a website has no picture to offer at all (not just "try later")
export class NoPictureError extends Error {}

// The settings each step needs, from Vercel's Environment Variables
export function settings() {
  return {
    notion: { token: process.env.NOTION_TOKEN },
    github: { token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_ASSETS_REPO },
  };
}

// Returns { image, link }. Throws QuotaError when no screenshots are left.
// `screenshot: false` only looks for a social preview image.
export async function makeThumbnail({ notion, github }, pageId, row, { screenshot = true } = {}) {
  let image;
  if (row.oldScreenshotUrl) {
    image = await downloadImage(row.oldScreenshotUrl);   // no screenshot needed
  } else {
    ({ image } = await photograph(github, row.url, { screenshot }));
  }

  const link = await saveImageToGitHub(github, fileName(row.url), image);
  await setThumbnail(notion, pageId, link);
  return { image, link };
}

// Screenshots below this size are suspicious: a "verify you're human" page is
// 16-18 KB, most real pages are well above 20 KB.
const PLAIN_BYTES = 20 * 1024;

// A screenshot of the website or, when it's blocked, its social preview image.
// Returns { image, kind: "screenshot" | "preview" }. Throws NoPictureError if
// neither works, or QuotaError / BusyError when it's worth trying again later.
// `screenshot: false` only looks for the preview image.
// `byHand`: you asked for it (and can undo it), so also try what rarely works.
// Automatic runs don't: every try counts towards the few free ones a day.
export async function photograph(github, url, { byHand = false, screenshot = true } = {}) {
  const page = await readPage(url);
  if (page.gone && !byHand) throw new NoPictureError(`Website is gone: ${url}`);
  const out = (await readQuota(github)).out;
  let later = null;                     // a "try again later" from the preview service
  const preview = (service) => findPreview(github, url, { service, sameSite: true, page })
    .catch((err) => { if (err instanceof QuotaError || err instanceof BusyError) later = err; return null; });

  // The site turns automated visitors away: a screenshot would show just that
  if (page.blocked || !screenshot) {
    const image = await preview(!out);
    if (image) return { image, kind: "preview" };
    if (!screenshot || !byHand) throw out ? new QuotaError("Daily limit reached") : later || new NoPictureError(`No preview image: ${url}`);
  }

  let problem, plain;
  if (out) {
    problem = new QuotaError("Daily screenshot limit reached");
  } else {
    try {
      const image = await captureScreenshot(url, { fresh: byHand });
      if (image.bytes.length >= PLAIN_BYTES) return { image, kind: "screenshot" };
      if (byHand && image.bytes.length >= NEARLY_EMPTY_BYTES && !page.blocked) plain = image;
      problem = new Error("The picture came out empty or blocked");
    } catch (err) {
      problem = err;
    } finally {
      await rememberQuota(github);   // even if the capture failed
    }
  }
  // No good screenshot: the preview image, or else a plain-looking screenshot
  // (some websites really are that simple)
  if (!page.blocked) {
    const image = await preview(!plain && !(problem instanceof QuotaError));
    if (image) return { image, kind: "preview" };
  }
  if (plain) return { image: plain, kind: "screenshot" };
  if (problem instanceof QuotaError || problem instanceof BusyError) throw problem;
  throw later || new NoPictureError(`${problem.message} (${url})`);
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
