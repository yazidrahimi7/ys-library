/*
  PASSWORD — checks the "X-Upload-Password" header against the
  UPLOAD_PASSWORD Environment Variable (used by api/card.js and api/retake.js).
*/
import { timingSafeEqual } from "node:crypto";

// A wrong password waits this long before answering, to slow down guessing
const WRONG_PASSWORD_DELAY_MS = 1500;

// True when the password is right. Otherwise it has already sent the answer.
export async function passwordOk(req, res) {
  const password = process.env.UPLOAD_PASSWORD;
  if (!password) {
    res.status(500).json({ error: "This isn't set up (UPLOAD_PASSWORD missing)" });
    return false;
  }
  if (sameText(String(req.headers["x-upload-password"] || ""), password)) return true;
  await new Promise((r) => setTimeout(r, WRONG_PASSWORD_DELAY_MS));
  res.status(401).json({ error: "Wrong password" });
  return false;
}

// Compare secrets without leaking how many characters matched
function sameText(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
