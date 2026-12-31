/*
  ============================================================
  DUPLICATES — is this website already in Notion?
  ============================================================
  Used by:
    - api/check.js                (live check while typing in the Submit form)
    - api/submit.js               (refuses a duplicate)
    - scripts/find-duplicates.mjs (npm run duplicates)

  Two links are the same page when only these differ: http/https, "www.",
  a slash at the end, "#section", and tracking bits like ?ref= or ?utm_source=.
*/

import { fetchLinkRows } from "./notion.js";

const TRACKING = /^(utm_.*|ref|referrer|source|via|fbclid|gclid|igshid|mc_cid|mc_eid)$/i;

// "https://www.Example.com/?ref=x" → "example.com"
export function hostKey(link) {
  try { return new URL(link).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

// "https://www.Example.com/work/?ref=x#top" → "example.com/work"
export function linkKey(link) {
  const host = hostKey(link);
  if (!host) return "";
  const url = new URL(link);
  const params = [...url.searchParams].filter(([name]) => !TRACKING.test(name)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = params.length ? "?" + new URLSearchParams(params) : "";
  return host + (url.port ? ":" + url.port : "") + url.pathname.replace(/\/+$/, "") + query;
}

// Stand-in links ("www", "google.com") used for rows that have no real link.
// Sharing one doesn't make two rows duplicates.
export function isPlaceholder(link) {
  return !hostKey(link).includes(".") || linkKey(link) === "google.com";
}

// Returns { status, title, sameSite }:
//   status    "published" (on the site), "pending" (sent, not published) or "new"
//   title     the card's title — only when it's published, so nothing about
//             unpublished rows is shown to visitors
//   sameSite  how many other published pages from this website there are
export async function checkLink(notion, link) {
  if (isPlaceholder(link)) return { status: "new", title: "", sameSite: 0 };
  const host = hostKey(link);
  const key = linkKey(link);
  const rows = (await fetchLinkRows(notion, host)).filter((r) => hostKey(r.url) === host);
  const same = rows.filter((r) => linkKey(r.url) === key);
  const live = same.find((r) => r.published);
  return {
    status: live ? "published" : same.length ? "pending" : "new",
    title: live ? live.title : "",
    sameSite: rows.filter((r) => r.published && linkKey(r.url) !== key).length,
  };
}

export function duplicateMessage({ status, title }) {
  if (status === "published") return `Already in the library${title ? ` as “${title.replace(/⭐/g, "").trim()}”` : ""}.`;
  if (status === "pending") return "Already submitted and waiting for review.";
  return "";
}
