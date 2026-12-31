/*
  npm run duplicates             lists websites that are in Notion more than once
  npm run duplicates -- --remove also moves the extra UNPUBLISHED rows to Notion's trash

  Published rows are never removed. In each group the published row is kept, or
  the oldest one if none is published. A row is only removed when its title matches
  the kept row's too. _archive rows and stand-in links (google.com, www) are ignored.
*/
import { fetchLinkRows, trashRow } from "../lib/notion.js";
import { isPlaceholder, linkKey } from "../lib/duplicates.js";

const notion = { token: process.env.NOTION_TOKEN, databaseId: process.env.NOTION_DATABASE_ID };
const remove = process.argv.includes("--remove");

const rows = await fetchLinkRows(notion);
const groups = new Map();
for (const row of rows) {
  const key = linkKey(row.url);
  if (key && !isPlaceholder(row.url)) groups.set(key, [...(groups.get(key) || []), row]);
}

const plain = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
let extras = 0;
let byHand = 0;
let count = 0;
for (const [key, list] of groups) {
  if (list.length < 2) continue;
  count++;
  list.sort((a, b) => b.published - a.published || Date.parse(a.createdAt) - Date.parse(b.createdAt));
  console.log(`\n${key}`);
  for (const [i, row] of list.entries()) {
    const extra = i > 0 && !row.published && plain(row.title) === plain(list[0].title);
    if (extra) extras++;
    if (i > 0 && !extra) byHand++;
    const note = i === 0 ? "keep" : extra ? (remove ? "moved to trash" : "extra") : "check by hand";
    if (extra && remove) await trashRow(notion, row.id);
    console.log(`  ${row.published ? "published  " : "unpublished"}  ${row.createdAt.slice(0, 10)}  ${row.title || "(no title)"}  [${row.types.join(", ")}]  - ${note}`);
  }
}
const pending = rows.filter((r) => !r.published).length;
console.log(`\n${rows.length} rows with a link (${pending} unpublished). ${count} websites are in more than once.`);
console.log(`${extras} extra unpublished ${remove ? "moved to trash" : "can be removed"}, ${byHand} to check by hand.`);
if (extras && !remove) console.log("To remove the extra unpublished ones: npm run duplicates -- --remove");
