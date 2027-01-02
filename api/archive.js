/*
  ============================================================
  /api/archive — the private "_archive" folder, behind a 6-digit PIN.
  ============================================================
  GET              → the archive's cards
  POST             → add one: { title, url, tab } (title and url are optional, but
                     not both empty), or for Le Dot { title, description, tab, video }.
                     `video` (optional) is the path of an uploaded video; to get
                     one, POST { startVideo: { type, size } } first and send the
                     file to the link it gives (see lib/videos.js)
                     For Le Mage: the image file itself as the body
                     (application/octet-stream), with its tab and title in the
                     X-Tab and X-Title headers (URL-encoded). A small
                     preview may follow the image in the same body; X-Preview
                     is then its size in bytes
  DELETE ?id=<id>  → remove one (unticks "Published" in Notion, so it's
                     hidden but not lost — tick it again to bring it back).
                     Its video, if any, is erased for good

  Every request must send the PIN in the "X-Archive-Pin" header. It's
  checked against the ARCHIVE_PIN Environment Variable in Vercel (6 digits)
  — never put the PIN itself in the code, this repo is public.

  Archive rows are Notion rows tagged "_archive" (ARCHIVE_TAG in
  lib/notion.js). They're never sent by /api/cards or saved in
  data/cms.json, so only someone with the PIN can see them.

  Notes in SECRET_TABS (none right now) are scrambled in Notion and readable
  here, with the ARCHIVE_KEY Environment Variable (see lib/secret.js).
*/

import { timingSafeEqual } from "node:crypto";
import { ARCHIVE_TABS, createArchiveImage, fetchPublishedCards, createArchiveRow, fetchRow, SECRET_TABS, setPublished, setText, VIDEO_TABS } from "../lib/notion.js";
import { hasKey, isSealed, seal, unseal } from "../lib/secret.js";
import { backupLink, deleteVideo, hasVideoStore, isVideoPath, splitVideo, startUpload, VideoError, videoExists, watchLinks, withVideo } from "../lib/videos.js";

// Length limits (characters)
const LIMITS = { title: 200, url: 1000, description: 2000 };

// Images are saved as they are, so they must fit in one request (Vercel: 4.5 MB)
const MAX_IMAGE_BYTES = 4.4 * 1024 * 1024;

// A wrong PIN waits this long before answering, to slow down guessing
const WRONG_PIN_DELAY_MS = 1500;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Use GET, POST or DELETE" });
  }

  const pin = String(process.env.ARCHIVE_PIN || "");
  if (!/^\d{6}$/.test(pin)) {
    return res.status(500).json({ error: "The archive isn't set up (ARCHIVE_PIN missing)" });
  }
  if (!sameText(String(req.headers["x-archive-pin"] || ""), pin)) {
    await new Promise((r) => setTimeout(r, WRONG_PIN_DELAY_MS));
    return res.status(401).json({ error: "Wrong PIN" });
  }

  const notion = { token: process.env.NOTION_TOKEN, databaseId: process.env.NOTION_DATABASE_ID };

  try {
    if (req.method === "GET") {
      const cards = await fetchPublishedCards(notion, { archived: true });
      await scrambleOldNotes(notion, cards);
      return res.status(200).json({ cards: await addVideos(cards.map(readable)) });
    }

    if (req.method === "DELETE") {
      const id = String(req.query?.id || "");
      if (!/^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i.test(id)) {
        return res.status(400).json({ error: "Bad id" });
      }
      // Only archive rows from our own database can be removed here
      const row = await fetchRow(notion, id);
      const ourDb = String(notion.databaseId || "").replace(/-/g, "");
      if (row.databaseId !== ourDb || !row.archived) return res.status(404).json({ error: "Not found" });
      await setPublished(notion, id, false);
      const { path } = splitVideo(readable({ title: row.title, description: row.description, types: row.types }).description);
      let videoLeft = false;
      if (path) await deleteVideo(path).catch((err) => { console.error(err); videoLeft = true; });
      return res.status(200).json({ ok: true, videoLeft });
    }

    if (Buffer.isBuffer(req.body)) {
      const tab = decode(req.headers["x-tab"]);
      const title = decode(req.headers["x-title"]).trim() || `Image ${new Date().toISOString().slice(0, 10)}`;
      // The preview, if any, is at the end
      const size = Number(req.headers["x-preview"]) || 0;
      if (!Number.isInteger(size) || size < 0 || size >= req.body.length) return res.status(400).json({ error: "Bad preview" });
      const bytes = req.body.subarray(0, req.body.length - size);
      const small = req.body.subarray(req.body.length - size);
      const contentType = imageType(bytes);
      const preview = size && imageType(small) ? { bytes: small, contentType: imageType(small) } : null;
      if (!ARCHIVE_TABS.includes(tab)) return res.status(400).json({ error: "That tab doesn't exist." });
      if (title.length > LIMITS.title) return res.status(400).json({ error: "That's too long." });
      if (!contentType) return res.status(400).json({ error: "Please choose a JPG, PNG, WebP, GIF or AVIF image." });
      if (bytes.length > MAX_IMAGE_BYTES) return res.status(400).json({ error: "That image is over 4.4 MB." });
      const card = await createArchiveImage(notion, { title, tab, bytes, contentType, preview });
      return res.status(200).json({ ok: true, card });
    }

    const body = typeof req.body === "object" && req.body ? req.body : {};
    if (body.startVideo) {
      if (!hasVideoStore()) return res.status(500).json({ error: "Videos aren't set up yet: connect a private Blob store in Vercel, then redeploy." });
      const { type, size } = body.startVideo;
      return res.status(200).json(await startUpload({ type, size }));
    }
    const title = String(body.title || "").trim();
    const url = String(body.url || "").trim();
    const description = String(body.description || "").trim();
    const tab = String(body.tab || "");
    if (tab && !ARCHIVE_TABS.includes(tab)) return res.status(400).json({ error: "That tab doesn't exist." });
    if (!title && description) return res.status(400).json({ error: "Add a name." });
    if (!title && !url) return res.status(400).json({ error: "Add a title or a link." });
    if (url && !isWebLink(url)) return res.status(400).json({ error: "That link doesn't look right." });
    if (title.length > LIMITS.title || url.length > LIMITS.url || description.length > LIMITS.description) return res.status(400).json({ error: "That's too long." });

    const video = String(body.video || "");
    if (video && (!VIDEO_TABS.includes(tab) || !isVideoPath(video))) return res.status(400).json({ error: "That video can't be added here." });

    const secret = SECRET_TABS.includes(tab);
    // Never save a readable copy by accident
    if (secret && !hasKey()) return res.status(500).json({ error: `${tab} isn't set up yet: add ARCHIVE_KEY in Vercel, then redeploy.` });
    if (video && !(await videoExists(video))) return res.status(400).json({ error: "The video didn't arrive. Choose it again." });
    const text = withVideo(description, video);
    const saved = secret ? { title: seal(title), description: seal(text) } : { title, description: text };
    const row = await createArchiveRow(notion, { ...saved, url, tab });
    const [card] = await addVideos([{ ...row, title, description: text }]);
    res.status(200).json({ ok: true, card });
  } catch (err) {
    if (err instanceof VideoError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(502).json({ error: "Something went wrong. Please try again." });
  }
}

const isIn = (tabs, card) => card.types.some((t) => tabs.some((s) => s.toLowerCase() === t.toLowerCase()));

// A scrambled card → the real text
function readable(card) {
  if (!isSealed(card.title) && !isSealed(card.description)) return card;
  try {
    return { ...card, title: unseal(card.title), description: unseal(card.description) };
  } catch {
    return { ...card, title: "Can't read this note", description: "It needs the ARCHIVE_KEY it was saved with." };
  }
}

// Takes the video out of each note's description and adds `video`: a link to
// watch it, or "" when the store can't be reached (the note still shows), and
// `videoBackup`: another way to load it, for when that link won't play
async function addVideos(cards) {
  const split = cards.map((c) => (isIn(VIDEO_TABS, c) ? splitVideo(c.description) : { description: c.description, path: "" }));
  const paths = split.map((s) => s.path).filter(Boolean);
  if (!paths.length) return cards;
  const links = await watchLinks(paths).catch((err) => { console.error(err); return []; });
  return cards.map((c, i) => {
    const { description, path } = split[i];
    return path ? { ...c, description, video: links[paths.indexOf(path)] || "", videoBackup: backupLink(path) } : c;
  });
}

// Notes that are still readable in Notion (from before, or typed there) get
// scrambled when the folder is opened, a few at a time
async function scrambleOldNotes(notion, cards) {
  if (!hasKey()) return;
  const plain = (text) => text && !isSealed(text);
  const todo = cards.filter((c) => isIn(SECRET_TABS, c) && (plain(c.title) || plain(c.description))).slice(0, 40);
  const next = async () => {
    const card = todo.shift();
    if (!card) return;
    const scrambled = (text) => (plain(text) ? seal(text) : text);
    const text = { title: scrambled(card.title), description: scrambled(card.description) };
    // If this fails the note simply stays as it was, until next time
    await setText(notion, card.id, text).catch((err) => console.error(err));
    await next();
  };
  await Promise.all([next(), next(), next()]);   // Notion allows about 3 a second
}

// What kind of image a file really is, from its first bytes ("" = not one)
function imageType(bytes) {
  const text = (from, to) => bytes.subarray(from, to).toString("latin1");
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (text(1, 4) === "PNG") return "image/png";
  if (text(0, 4) === "GIF8") return "image/gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (/^ftypavi[fs]$/.test(text(4, 12))) return "image/avif";
  return "";
}

function decode(header) {
  try { return decodeURIComponent(String(header || "")); } catch { return ""; }
}

function isWebLink(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// Compare secrets without leaking how many characters matched
function sameText(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
