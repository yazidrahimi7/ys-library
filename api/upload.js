/*
  ============================================================
  POST /api/upload — you add an image to the Screenshots gallery.
  ============================================================
  Only for you: the request must include your password (the
  UPLOAD_PASSWORD Environment Variable in Vercel — never put the
  password itself in the code, this repo is public). The images go into the
  public GitHub assets repo, so random visitors must not be able to
  add files there.

  Steps: check the password → check the image → save it in the assets repo
  (screenshots/ folder) → add a published row in Notion tagged
  GALLERY_TYPE, with the image link in "thumbnail" and your tags in "tags".

  The browser shrinks the image before sending it (see js/app.js),
  because Vercel accepts at most ~4.5 MB per request.
*/

import { timingSafeEqual } from "node:crypto";
import { createImageRow } from "../lib/notion.js";
import { saveImageToGitHub } from "../lib/github.js";
import { MAX_IMAGE_BYTES, readImage } from "../lib/images.js";

// Must match the gallery category's `name` in js/config.js
// and the "type" tag in Notion
const GALLERY_TYPE = "Screenshots";

// Tags: at most this many, each at most this long (characters)
const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 30;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }

  const password = process.env.UPLOAD_PASSWORD;
  if (!password) return res.status(500).json({ error: "Uploads aren't set up (UPLOAD_PASSWORD missing)" });
  if (!sameText(String(req.headers["x-upload-password"] || ""), password)) {
    return res.status(401).json({ error: "Wrong password" });
  }

  const body = typeof req.body === "object" && req.body ? req.body : {};
  const image = readImage(body.image);
  if (!image) return res.status(400).json({ error: "Please choose a JPG, PNG or WebP image." });
  if (image.bytes.length > MAX_IMAGE_BYTES) return res.status(400).json({ error: "That image is too large." });

  const tags = cleanTags(body.tags);
  // Notion needs a title; images get an automatic one, e.g. "Screenshot 2026-10-09"
  const title = `Screenshot ${new Date().toISOString().slice(0, 10)}`;

  try {
    const github = { token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_ASSETS_REPO };
    const imageUrl = await saveImageToGitHub(github, slug(tags[0] || "screenshot"), image, "screenshots");
    const card = await createImageRow(
      { token: process.env.NOTION_TOKEN, databaseId: process.env.NOTION_DATABASE_ID },
      { title, tags, type: GALLERY_TYPE, imageUrl }
    );
    res.status(200).json({ ok: true, card });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Upload failed. Please try again." });
  }
}

// "Onboarding, fintech , #Dark,,onboarding" → ["Onboarding", "fintech", "Dark"]
// Same rules as tagsFrom() in js/app.js. Notion tags can't contain commas.
function cleanTags(input) {
  const parts = Array.isArray(input) ? input : String(input || "").split(",");
  const seen = new Set();
  const tags = [];
  for (const part of parts) {
    const tag = String(part).trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length === MAX_TAGS) break;
  }
  return tags;
}

// Compare secrets without leaking how many characters matched
function sameText(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// "My Screenshot!" → "my-screenshot"
function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "screenshot";
}
