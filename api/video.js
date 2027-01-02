/*
  ============================================================
  /api/video — the backup way to watch a private Le Dot video.
  ============================================================
  GET ?path=…&until=…&key=…   (links made by backupLink in lib/videos.js)

  The page first plays a video straight from the private store. Phones ask for
  a video in small pieces, and if the store doesn't answer that properly, the
  page comes here instead: this always sends exactly the piece asked for.

  The link is only handed out after the PIN, works for one video, and stops
  working after a few hours.
*/

import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { backupLinkWorks, videoSize, videoType, watchLinks } from "../lib/videos.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (!["GET", "HEAD"].includes(req.method)) {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ error: "Use GET" });
  }
  const { path, until, key } = req.query || {};
  if (!backupLinkWorks(path, until, key)) return res.status(403).json({ error: "This link has expired" });

  const stop = new AbortController();
  res.on("close", () => stop.abort());   // the viewer paused or left
  try {
    const size = await videoSize(path);
    const piece = readRange(req.headers.range, size);
    res.setHeader("Accept-Ranges", "bytes");
    if (!piece) {
      res.setHeader("Content-Range", `bytes */${size}`);
      return res.status(416).end();
    }
    const { start, end, partial } = piece;
    res.setHeader("Content-Type", videoType(path));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Length", String(end - start + 1));
    if (partial) res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.status(partial ? 206 : 200);
    if (req.method === "HEAD") return res.end();

    const [url] = await watchLinks([path]);
    await pipeline(Readable.from(readPiece(url, start, end, size, stop.signal)), res);
  } catch (err) {
    if (stop.signal.aborted) return;
    console.error(err);
    if (res.headersSent) return res.destroy();
    for (const name of ["Content-Length", "Content-Range", "Content-Type"]) res.removeHeader(name);
    res.status(502).json({ error: "The video can't load right now" });
  }
}

// "bytes=0-1" → { start, end }. No (or odd) header: everything. null: outside the file.
function readRange(header, size) {
  const found = /^bytes=(\d*)-(\d*)$/.exec(header || "");
  if (!found || (!found[1] && !found[2])) return { start: 0, end: size - 1, partial: false };
  const start = found[1] ? Number(found[1]) : Math.max(0, size - Number(found[2]));
  const end = found[1] && found[2] ? Math.min(Number(found[2]), size - 1) : size - 1;
  return start > end || start >= size ? null : { start, end, partial: true };
}

// The bytes from start to end. Asks the store for just those; if it sends
// something else, takes the whole file and cuts them out.
async function* readPiece(url, start, end, size, signal) {
  const ask = (headers) => fetch(url, { signal, headers: { "Accept-Encoding": "identity", ...headers } });
  let reply = await ask({ Range: `bytes=${start}-${end}` });
  let at = start;
  if (reply.status !== 206 || reply.headers.get("content-range") !== `bytes ${start}-${end}/${size}`) {
    if (reply.status !== 200) {
      await reply.body?.cancel();
      reply = await ask();
    }
    if (reply.status !== 200) throw new Error(`Video store answered ${reply.status}`);
    at = 0;
  }
  for await (const chunk of reply.body) {
    const from = Math.max(0, start - at), to = Math.min(chunk.length, end + 1 - at);
    if (to > from) yield chunk.subarray(from, to);
    at += chunk.length;
    if (at > end) return;
  }
  throw new Error("The video ended too early");
}
