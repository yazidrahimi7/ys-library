/*
  CARDS — loading, sorting, searching and small text helpers.
*/
import config, { allCategories } from "../config.js";

// Where cards come from, tried in order:
//   1. /api/cards      — live from Notion (on Vercel, see api/cards.js)
//   2. /data/cms.json  — saved copy from `npm run sync` (used when running locally)
const CARD_SOURCES = ["/api/cards", "/data/cms.json"];

export async function loadCards() {
  for (const url of CARD_SOURCES) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const { cards } = await res.json();
      if (Array.isArray(cards)) return cards.map(prepareCard);
    } catch {
      // Not available here (or not JSON) — try the next source
    }
  }
  console.warn("No cards available");
  return [];
}

// Each Notion "type" tag is matched to a category by name, e.g. "Web" → #web.
export function prepareCard(c) {
  const byName = (name) =>
    allCategories.find((cat) => [cat.name, cat.id, cat.alsoTag].some((n) => n?.toLowerCase() === name.toLowerCase()));
  return {
    ...c,
    categories: [...new Set(c.types.map(byName).filter(Boolean).map((cat) => cat.id))],
    createdAt: Date.parse(c.createdAt) || 0,
  };
}

// Order: ⭐ in the title first, then by Notion "order" (empty = last), then newest.
export function sortCards(cards) {
  return [...cards].sort(
    (a, b) =>
      isStarred(b) - isStarred(a) ||
      (a.order ?? Infinity) - (b.order ?? Infinity) ||
      b.createdAt - a.createdAt
  );
}
const isStarred = (card) => (card.title.includes("⭐") ? 1 : 0);

export const cardsFor = (cards, categoryId) => sortCards(cards.filter((c) => c.categories.includes(categoryId) && !isNote(c)));

// A note has no link and no image, just a title and description (e.g. a Figma
// plugin). Notes are listed under "More", below their category's cards.
export const isNote = (card) => !card.url && !card.thumbnail;
export const notesFor = (cards, categoryId) => sortCards(cards.filter((c) => c.categories.includes(categoryId) && isNote(c)));

// Does the card have this Notion "type" tag? (any capitalisation)
export const hasTag = (card, tag) => card.types.some((t) => t.toLowerCase() === String(tag).toLowerCase());
export const isFeatured = (card) => hasTag(card, config.featuredTag);

// The ⭐ only pins a card to the top of its lists — don't show it in the title
export const displayTitle = (title) => title.replace(/⭐/g, "").trim();

// Search looks at the title, description, link, categories and tags
export function matches(card, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [card.title, card.description, card.url, ...card.types, ...(card.tags || [])].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

// Search results, best match first: the name counts most, then categories and
// tags, the address, and last the description. Equal ones keep the usual order.
export function searchCards(cards, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const whole = words.join(" ");
  const startsWord = (text, word) => text.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(word));
  const score = (card) => {
    const title = displayTitle(card.title).toLowerCase();
    const labels = [...card.types, ...(card.tags || [])].join(" ").toLowerCase();
    let total = title === whole ? 1000 : title.startsWith(whole) ? 200 : 0;
    for (const word of words) {
      if (startsWord(title, word)) total += 50;
      else if (title.includes(word)) total += 30;
      if (startsWord(labels, word)) total += 20;
      if (domainOf(card.url).includes(word)) total += 10;
      if (card.description.toLowerCase().includes(word)) total += 5;
    }
    return total;
  };
  return sortCards(cards.filter((c) => matches(c, query)))
    .map((card) => ({ card, score: score(card) }))
    .sort((a, b) => b.score - a.score)
    .map((r) => r.card);
}

// The newest website cards, for "New" on the All page
export function newCards(cards, count, days) {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  return cards
    .filter((c) => c.createdAt > since && c.url && c.categories.length && !isFeatured(c))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, count);
}

// "https://www.example.com/page" → "example.com"
export function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

// "example.com" → "https://example.com"
export function normalizeUrl(value = "") {
  const v = value.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : "https://" + v;
}

// Message for errors that don't come with one (e.g. no API when running locally)
export function submitErrorFor(status) {
  if (status === 404 || status === 405 || status === 501) return "This only works on the live site.";
  return "Something went wrong. Please try again.";
}

// "Onboarding, fintech , #Dark,,onboarding" → ["Onboarding", "fintech", "Dark"]
// (same rules as cleanTags() in api/upload.js: max 10 tags, 30 characters each)
export function tagsFrom(text) {
  const seen = new Set();
  const tags = [];
  for (const part of text.split(",")) {
    const tag = part.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 30);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length === 10) break;
  }
  return tags;
}

// Phone screenshots can be several MB; make a JPEG at most 1200px wide
// (and 4000px tall) so uploads are quick and fit Vercel's size limit.
export async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file isn't an image this browser can read."));
      i.src = url;
    });
    const scale = Math.min(1, 1200 / img.naturalWidth, 4000 / img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    let data = canvas.toDataURL("image/jpeg", 0.85);
    if (data.length > 3_500_000) data = canvas.toDataURL("image/jpeg", 0.7);
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// The upload password is remembered in this browser only, after it works once
export function savedPassword() {
  try { return localStorage.getItem("uploadPassword") || ""; } catch { return ""; }
}
export function savePassword(password) {
  try { password ? localStorage.setItem("uploadPassword", password) : localStorage.removeItem("uploadPassword"); } catch {}
}

// e.g. "in about 3 hours" / "in a few minutes"
export function timeFromNow(ms) {
  const hours = Math.round((ms - Date.now()) / 3600000);
  if (hours >= 2) return `in about ${hours} hours`;
  if (hours === 1) return "in about an hour";
  return "in a few minutes";
}
