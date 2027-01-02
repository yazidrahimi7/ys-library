/*
  IMAGES — checks a picture sent by the browser (api/upload.js, api/submit.js).
*/

// The browser shrinks pictures first; Vercel accepts at most ~4.5 MB per request
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

// "data:image/jpeg;base64,..." → { bytes, contentType }, only for real image files
export function readImage(dataUrl) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  const type = match[1];
  // Check the file really starts like that kind of image
  const looksRight =
    (type === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8) ||
    (type === "image/png" && bytes.subarray(1, 4).toString() === "PNG") ||
    (type === "image/webp" && bytes.subarray(8, 12).toString() === "WEBP");
  return looksRight ? { bytes: new Uint8Array(bytes), contentType: type } : null;
}
