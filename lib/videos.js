/*
  VIDEOS — private videos for Le Dot notes, kept in Vercel Blob (a PRIVATE store).
  Used by api/archive.js, always after the PIN check.

  The browser sends the video straight to the store with a link that only works
  for that one file (Vercel's own functions take at most 4.5 MB). Watching also
  needs a signed link, which stops working after a few hours.

  Setup: see "Videos in Le Dot" in README.md. Connecting the store to the
  project in Vercel sets everything this needs; nothing goes in the code.

  A note's video is remembered as a last line in its description, "[video:…]".
  The site hides that line; removing it in Notion unlinks the video.
*/

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { BlobNotFoundError, del, head, issueSignedToken, list, presignUrl } from "@vercel/blob";

const MB = 1024 * 1024;
export const MAX_VIDEO_MB = 100;       // same as MAX_VIDEO_MB in src/lib/archive.js
// The free plan has 1 GB. Going over it locks the store for 30 days, so stop before.
const MAX_TOTAL_MB = 900;
const UPLOAD_MINUTES = 60;
const WATCH_HOURS = 6;

const TYPES = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
const FOLDER = "archive/";
const PATH = /^archive\/[0-9a-f-]{36}\.(mp4|mov|webm)$/;
const MARK = /\n?\[video:(archive\/[0-9a-f-]{36}\.(?:mp4|mov|webm))\]$/;

export const hasVideoStore = () => Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
export const isVideoPath = (path) => PATH.test(path);

// A message that's fine to show in the form
export class VideoError extends Error {}

// Description + video ⇄ the one text saved in Notion
export const withVideo = (description, path) => (path ? `${description}\n[video:${path}]` : description);
export function splitVideo(text) {
  const found = text.match(MARK);
  return found ? { description: text.slice(0, found.index), path: found[1] } : { description: text, path: "" };
}

// A link to upload one video of at most `size` bytes → { path, uploadUrl }
export async function startUpload({ type, size }) {
  const ext = Object.keys(TYPES).find((e) => TYPES[e] === type);
  if (!ext) throw new VideoError("Please choose an MP4, MOV or WebM video.");
  if (!Number.isInteger(size) || size <= 0) throw new VideoError("That video is empty.");
  if (size > MAX_VIDEO_MB * MB) throw new VideoError(`That video is over ${MAX_VIDEO_MB} MB.`);
  if ((await usedBytes()) + size > MAX_TOTAL_MB * MB) {
    throw new VideoError("Your free video storage is almost full. Delete a note with a video first.");
  }
  const path = `${FOLDER}${randomUUID()}.${ext}`;
  const limits = { allowedContentTypes: [type], maximumSizeInBytes: size };
  const validUntil = Date.now() + UPLOAD_MINUTES * 60_000;
  const token = await issueSignedToken({ pathname: path, operations: ["put"], validUntil, ...limits });
  const { presignedUrl } = await presignUrl(token, {
    operation: "put", pathname: path, access: "private", validUntil, addRandomSuffix: false, allowOverwrite: false, ...limits,
  });
  return { path, uploadUrl: presignedUrl };
}

async function usedBytes() {
  let total = 0, cursor;
  do {
    const page = await list({ cursor, limit: 1000 });
    total += page.blobs.reduce((sum, b) => sum + b.size, 0);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return total;
}

// Did the upload really arrive?
export async function videoExists(path) {
  try {
    await head(path);
    return true;
  } catch (err) {
    if (err instanceof BlobNotFoundError) return false;
    throw err;
  }
}

// Links to watch these videos, in the same order
export async function watchLinks(paths) {
  const validUntil = Date.now() + WATCH_HOURS * 3_600_000;
  const token = await issueSignedToken({ pathname: "*", operations: ["get"], validUntil });
  return Promise.all(paths.map(async (path) =>
    (await presignUrl(token, { operation: "get", pathname: path, access: "private", validUntil })).presignedUrl));
}

// A link to the same video through our own site (see api/video.js), signed so
// it can't be changed to another video or a later time
export function backupLink(path) {
  const until = Date.now() + WATCH_HOURS * 3_600_000;
  return `/api/video?${new URLSearchParams({ path, until, key: signature(path, until) })}`;
}
export function backupLinkWorks(path, until, key) {
  if (typeof path !== "string" || !isVideoPath(path) || !(Number(until) > Date.now())) return false;
  const given = Buffer.from(String(key || "")), real = Buffer.from(signature(path, until));
  return given.length === real.length && timingSafeEqual(given, real);
}
// Any secret only the server knows will do; this one is always there
function signature(path, until) {
  if (!process.env.NOTION_TOKEN) throw new Error("Missing NOTION_TOKEN");
  return createHmac("sha256", process.env.NOTION_TOKEN).update(`video|${path}|${until}`).digest("base64url");
}

export const videoSize = async (path) => (await head(path)).size;
export const videoType = (path) => TYPES[path.split(".").pop()];

// Erases the file for good
export const deleteVideo = (path) => del(path);
