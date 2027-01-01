/*
  TRIED — cards we couldn't get any picture for: no screenshot and no social
  preview. They're left alone for RETRY_DAYS, so they don't use up the free
  daily pictures. Kept in the assets repo (status/no-picture.json) as
  { "<card id>": <time of the last try> }.
*/

import { readFile, putFile } from "./github.js";

const PATH = "status/no-picture.json";
const RETRY_DAYS = 30;

// Returns { has(id) }: true when the card was tried recently
export async function readTried(github) {
  const times = parse(await readFile(github, PATH).catch(() => null));
  return { has: (id) => Date.now() - (times[plain(id)] || 0) < RETRY_DAYS * 86400000 };
}

export async function rememberTried(github, ids) {
  if (!ids.length) return;
  // Several cards may be saving at once; GitHub then refuses all but one: try again
  for (let attempt = 1; ; attempt++) {
    const file = await readFile(github, PATH);
    const times = parse(file);
    for (const id of ids) times[plain(id)] = Date.now();
    try {
      return await putFile(github, PATH, JSON.stringify(times, null, 2) + "\n", `No picture found: ${ids.length}`, file?.sha);
    } catch (err) {
      if (attempt === 5) throw err;
      await new Promise((r) => setTimeout(r, 300 * attempt + Math.random() * 700));
    }
  }
}

const plain = (id) => id.replace(/-/g, "");
function parse(file) {
  try { return JSON.parse(file.text); } catch { return {}; }
}
