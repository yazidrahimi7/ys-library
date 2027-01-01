/*
  ============================================================
  PREVIEW — a website's social preview image.
  ============================================================
  The picture WhatsApp, X and others show for a link. Websites name it in
  their page (<meta property="og:image">), so no screenshot is needed.

    1. Read the page ourselves (free, no limit).
    2. If that fails, ask Microlink, a link preview service. It counts
       towards the same free daily limit as screenshots.
*/

import { BusyError, downloadImage, fetchPreviewLink, QuotaError } from "./screenshot.js";

const PAGE_MS = 8000;
const MAX_PAGE_CHARS = 1_000_000;
const MIN_BYTES = 3 * 1024;              // smaller is a logo or an empty picture
const MAX_BYTES = 3 * 1024 * 1024;
const TYPES = /^image\/(png|jpe?g|webp|avif|gif)\b/i;

// Returns { bytes, contentType }, or null if the website has no usable one.
// `service: false` skips Microlink (when its daily limit is used up).
// `sameSite` refuses addresses that now lead to a different website.
// `page`: what readPage() gave, if you already have it.
export async function getPreviewImage(siteUrl, { service = true, sameSite = false, page } = {}) {
  page ??= await readPage(siteUrl);
  if (sameSite && page.url && !isSameSite(siteUrl, page.url)) return null;

  const own = page.image && (await download(page.image));
  if (own || !service) return own || null;

  const found = await fetchPreviewLink(siteUrl).catch((err) => {
    if (err instanceof QuotaError || err instanceof BusyError) throw err;
    return null;
  });
  if (!found?.image || (sameSite && found.url && !isSameSite(siteUrl, found.url))) return null;
  return download(found.image);
}

// Looks at a page. Returns { url, image, blocked, gone }: where the link ended up,
// its preview image ("" if none), whether the site turns automated visitors away
// ("verify you're human", access denied, no answer) and whether the page or the
// whole website no longer exists. Never throws.
export async function readPage(siteUrl) {
  try {
    const res = await fetch(siteUrl, {
      signal: AbortSignal.timeout(PAGE_MS),
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)" },
    });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return { url: res.url, image: "", blocked: [401, 403, 429].includes(res.status), gone: [404, 410].includes(res.status) };
    }
    return { url: res.url, image: imageFromHtml((await res.text()).slice(0, MAX_PAGE_CHARS), res.url), blocked: false, gone: false };
  } catch (err) {
    // Address doesn't exist, refuses to connect, or has a broken certificate
    const gone = /ENOTFOUND|ECONNREFUSED|SSL|TLS|CERT/i.test(err?.cause?.code || "");
    return { url: "", image: "", blocked: !gone, gone };
  }
}

// The preview image named in a page's <meta> tags, as a full link ("" if none)
export function imageFromHtml(html, pageUrl) {
  const found = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const name = /\b(?:property|name)\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1].toLowerCase();
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (name && content) found[name] ||= (content[1] ?? content[2]).trim().replace(/&amp;/g, "&");
  }
  const link = found["og:image:secure_url"] || found["og:image"] || found["og:image:url"]
    || found["twitter:image"] || found["twitter:image:src"];
  try { return link ? new URL(link, pageUrl).href : ""; } catch { return ""; }
}

async function download(link) {
  if (!isPublic(link)) return null;
  const image = await downloadImage(link).catch(() => null);
  if (!image || !TYPES.test(image.contentType)) return null;
  if (image.bytes.length < MIN_BYTES || image.bytes.length > MAX_BYTES) return null;
  return { ...image, contentType: image.contentType.split(";")[0].toLowerCase() };
}

// Only normal web addresses, never ones inside a private network
function isPublic(link) {
  try {
    const { protocol, hostname } = new URL(link);
    return /^https?:$/.test(protocol) && hostname.includes(".") && !/^[\d.]+$/.test(hostname)
      && !/\.(local|internal|localhost)$/i.test(hostname);
  } catch { return false; }
}

// "www.figma.com" and "help.figma.com" are the same website
function isSameSite(a, b) {
  const base = (url) => new URL(url).hostname.toLowerCase().split(".").slice(-2).join(".");
  try { return base(a) === base(b); } catch { return false; }
}
