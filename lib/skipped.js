/*
  ============================================================
  SKIPPED — cards whose website can't be photographed.
  ============================================================
  scripts/screenshots.mjs saves their Notion row ids in the assets repo
  (status/skipped.json), so it doesn't try them every time and the
  reminder on the site doesn't count them (src/lib/useScreenshotReminder.js).
*/

import { readFile, putFile } from "./github.js";

const PATH = "status/skipped.json";

export async function readSkipped(github) {
  const file = await readFile(github, PATH);
  return file ? JSON.parse(file.text) : [];
}

export async function saveSkipped(github, ids) {
  const file = await readFile(github, PATH);
  const text = JSON.stringify(ids, null, 2) + "\n";
  if (file?.text === text || (!file && !ids.length)) return;
  await putFile(github, PATH, text, `Skipped screenshots: ${ids.length}`, file?.sha);
}
