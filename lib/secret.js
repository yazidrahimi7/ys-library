/*
  SECRET — scrambles text before it's saved in Notion (AES-256-GCM).
  Used by api/archive.js for the tabs in SECRET_TABS (lib/notion.js): Notion
  only ever holds scrambled text, and the site shows it normally after the PIN.

  The key comes from the ARCHIVE_KEY Environment Variable in Vercel: a long
  random text. Never put it in the code, this repo is public.
  WITHOUT THAT KEY THE NOTES CAN'T BE READ AGAIN. Keep a copy somewhere safe.

  Saved as "enc1:" + base64url(12 random bytes + 16-byte seal + scrambled text)
*/

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const PREFIX = "enc1:";
const MIN_KEY_LENGTH = 32;

export const hasKey = () => String(process.env.ARCHIVE_KEY || "").trim().length >= MIN_KEY_LENGTH;
export const isSealed = (text) => text.startsWith(PREFIX);

function key() {
  if (!hasKey()) throw new Error(`ARCHIVE_KEY is missing or shorter than ${MIN_KEY_LENGTH} characters`);
  return Buffer.from(hkdfSync("sha256", process.env.ARCHIVE_KEY.trim(), "ys-library", "archive-notes", 32));
}

// "hello" → "enc1:…" (different every time, even for the same text)
export function seal(text) {
  if (!text) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

// "enc1:…" → "hello". Throws if the key is wrong or the text was changed.
export function unseal(sealed) {
  if (!isSealed(sealed)) return sealed;
  const bytes = Buffer.from(sealed.slice(PREFIX.length), "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}
