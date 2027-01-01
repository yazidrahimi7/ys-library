/*
  ============================================================
  SCREENSHOTS — with the Chrome on your computer, no daily limit.
  ============================================================
  Finds published cards without a picture and photographs their websites.

    1. npm run screenshots
         Takes the pictures into screenshots-preview/ and opens a page to
         look through them. Nothing is saved online yet.
    2. Don't like one? Delete its picture from screenshots-preview/.
    3. npm run screenshots:save
         Puts the pictures in the GitHub assets repo and their links in
         Notion, so they show on the site.

  Safe to stop and run again: it continues where it stopped.
  Websites that block screenshots get their social preview image (the one
  WhatsApp shows). Ones without any picture (offline...) and pictures you
  deleted are remembered in the assets repo (lib/skipped.js) and left out
  next time. To try those again:  npm run screenshots -- --retry

  Needs in .env: NOTION_TOKEN, NOTION_DATABASE_ID, GITHUB_TOKEN,
  GITHUB_ASSETS_REPO. Needs Chrome or Edge.
*/

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fetchPublishedCards, setThumbnail } from "../lib/notion.js";
import { saveImageToGitHub } from "../lib/github.js";
import { fileName } from "../lib/thumbnails.js";
import { getPreviewImage } from "../lib/preview.js";
import { readSkipped, saveSkipped } from "../lib/skipped.js";
import { VIEWPORT, WAIT_MS, HIDE_SELECTORS, CLEANUP_SCRIPT } from "../lib/screenshot.js";

const FOLDER = "screenshots-preview";
const LIST = path.join(FOLDER, "list.json");
const AT_ONCE = 8;                       // websites open at the same time
const LOAD_TIMEOUT = 25000;
const NEARLY_EMPTY = 16 * 1024;          // smaller pictures are probably blank

const has = (flag) => process.argv.includes(flag);
const notion = { token: process.env.NOTION_TOKEN, databaseId: process.env.NOTION_DATABASE_ID };
const github = { token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_ASSETS_REPO };
if (!notion.token || !notion.databaseId) stop("Missing NOTION_TOKEN or NOTION_DATABASE_ID in .env");
if (!github.token || !github.repo) stop("Missing GITHUB_TOKEN or GITHUB_ASSETS_REPO in .env");

// { cardId: { title, url, file } } or { cardId: { title, url, problem } }
const list = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, "utf8")) : {};
const pictureOf = (entry) => path.join(FOLDER, entry.file);
const hasPicture = (entry) => Boolean(entry?.file) && fs.existsSync(pictureOf(entry));
const writeList = () => fs.writeFileSync(LIST, JSON.stringify(list, null, 2));

// Never includes the private _archive rows (see fetchPublishedCards)
const missing = (await fetchPublishedCards(notion)).filter((c) => c.url && !c.thumbnail);

if (has("--save")) await save();
else await capture();

/* ---------- 1. Take the pictures ---------- */

async function capture() {
  const skipped = has("--retry") ? [] : await readSkipped(github).catch(tokenWarning);
  const todo = missing.filter((c) => !skipped.includes(c.id) && (has("--retry") ? !hasPicture(list[c.id]) : !list[c.id]));
  console.log(`${missing.length} cards without a picture, ${todo.length} to photograph\n`);
  if (!todo.length && !Object.keys(list).length) return;

  fs.mkdirSync(FOLDER, { recursive: true });
  if (todo.length) {
    const browser = await openBrowser();
    let next = 0, done = 0;
    const worker = async () => {
      while (next < todo.length) {
        const card = todo[next++];
        const entry = { title: card.title, url: card.url };
        try {
          const bytes = await photograph(browser, card.url);
          entry.file = `${fileName(card.url)}-${card.id.replace(/-/g, "").slice(-6)}.webp`;
          fs.writeFileSync(pictureOf(entry), bytes);
          if (bytes.length < NEARLY_EMPTY) entry.check = true;
        } catch (err) {
          const preview = await getPreviewImage(card.url, { service: false, sameSite: true }).catch(() => null);
          if (preview) {
            entry.type = preview.contentType;
            entry.file = `${fileName(card.url)}-${card.id.replace(/-/g, "").slice(-6)}.${preview.contentType.split("/")[1]}`;
            fs.writeFileSync(pictureOf(entry), preview.bytes);
          } else {
            entry.problem = err.message;
          }
        }
        list[card.id] = entry;
        writeList();
        console.log(`[${++done}/${todo.length}] ${card.title}: ${entry.problem || (entry.check ? "maybe empty, please check" : entry.type ? "✓ (social preview)" : "✓")}`);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    await browser.close();
  }

  const page = writePreview();
  const entries = Object.values(list);
  console.log(`\n${entries.filter(hasPicture).length} pictures ready, ${entries.filter((e) => e.problem).length} websites couldn't be photographed.`);
  console.log(`Look through them:  ${page}`);
  console.log("Delete any you don't like from that folder, then run:  npm run screenshots:save");
  if (!has("--no-open") && process.platform === "win32") spawn("explorer.exe", [page], { detached: true, stdio: "ignore" }).unref();
}

async function openBrowser() {
  const { default: puppeteer } = await import("puppeteer-core");
  const options = { headless: true, args: ["--hide-scrollbars", "--mute-audio"] };
  try {
    return await puppeteer.launch({ ...options, channel: "chrome" });
  } catch {
    const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
    if (fs.existsSync(edge)) return puppeteer.launch({ ...options, executablePath: edge });
    stop("Couldn't open Chrome or Edge. Install Google Chrome and try again.");
  }
}

// Same as the automatic screenshots: if removing popups leaves an almost
// empty page, take it again without that step and keep the fuller picture.
async function photograph(browser, url) {
  const cleaned = await photographOnce(browser, url, true);
  if (cleaned.length >= NEARLY_EMPTY) return cleaned;
  const plain = await photographOnce(browser, url, false).catch(() => cleaned);
  return plain.length > cleaned.length ? plain : cleaned;
}

async function photographOnce(browser, url, cleanup) {
  const context = await browser.createBrowserContext();   // no cookies or logins
  try {
    const page = await context.newPage();
    await page.setViewport(VIEWPORT);
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    let status = 0;
    page.on("response", (r) => {
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status();
    });
    await page.goto(url, { waitUntil: "load", timeout: LOAD_TIMEOUT }).catch((err) => {
      // Slow page that did answer: photograph what's there
      if (err.name !== "TimeoutError" || !status) throw new Error(plainReason(err));
    });
    if (cleanup) {
      await page.addStyleTag({ content: HIDE_SELECTORS.map((s) => `${s}{display:none !important}`).join("\n") }).catch(() => {});
      await page.evaluate(CLEANUP_SCRIPT).catch(() => {});
    }
    await new Promise((r) => setTimeout(r, WAIT_MS));

    const text = await page.evaluate(() => `${document.title}\n${document.body?.innerText.slice(0, 600) || ""}`).catch(() => "");
    if (/just a moment|verify(ing)? (that )?you are (a )?human|not a (ro)?bot|security verification|you have been blocked|access denied|attention required|vercel security checkpoint/i.test(text)) {
      throw new Error("blocks automated browsers");
    }
    if (status >= 400) throw new Error(status === 404 || status === 410 ? "page not found" : `website answered with error ${status}`);
    return await page.screenshot({ type: "webp", quality: 82 });
  } finally {
    await context.close().catch(() => {});
  }
}

function plainReason(err) {
  const m = err.message;
  if (/NAME_NOT_RESOLVED/.test(m)) return "website no longer exists";
  if (/SSL|CERT/.test(m)) return "secure connection error";
  if (err.name === "TimeoutError" || /TIMED_OUT/.test(m)) return "took too long to open";
  return `didn't open (${m.match(/net::(\w+)/)?.[1] || m.slice(0, 60)})`;
}

function writePreview() {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const entries = Object.values(list);
  const pictures = entries.filter(hasPicture).sort((a, b) => Boolean(b.check) - Boolean(a.check));
  const problems = entries.filter((e) => e.problem);
  const file = path.resolve(FOLDER, "index.html");
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>Screenshots preview</title>
<style>body{margin:24px;background:#0a0b0f;color:#faf8f5;font:14px/1.5 system-ui}a{color:inherit}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px}img{display:block;width:100%;aspect-ratio:16/10;border-radius:6px;background:#121715}small{color:#969e9b}b.check{color:#ffb454}</style>
<h1>${pictures.length} pictures</h1><p>Don't like one? Delete its file from the screenshots-preview folder, then run <code>npm run screenshots:save</code>.</p>
<main>${pictures.map((e) => `<div><img loading="lazy" src="${esc(e.file)}"><a href="${esc(e.url)}">${esc(e.title)}</a>${e.check ? ' <b class="check">maybe empty</b>' : ""}<br><small>${esc(e.file)}</small></div>`).join("")}</main>
<h2>${problems.length} couldn't be photographed</h2><ul>${problems.map((e) => `<li><a href="${esc(e.url)}">${esc(e.title)}</a>: ${esc(e.problem)}</li>`).join("")}</ul>`);
  return file;
}

/* ---------- 2. Save them online ---------- */

async function save() {
  if (!Object.keys(list).length) stop("Nothing to save yet. First run:  npm run screenshots");
  const before = await readSkipped(github).catch((err) => stop(tokenProblem(err)));   // also checks the token first
  const stillMissing = new Set(missing.map((c) => c.id));   // not given a picture meanwhile
  const ready = Object.entries(list).filter(([id, e]) => hasPicture(e) && stillMissing.has(id));
  const without = Object.entries(list).filter(([id, e]) => !hasPicture(e) && stillMissing.has(id));
  console.log(`${ready.length} pictures to save\n`);

  let failed = 0;
  for (const [i, [id, entry]] of ready.entries()) {
    const label = `[${i + 1}/${ready.length}] ${entry.title}`;
    try {
      const bytes = fs.readFileSync(pictureOf(entry));
      const link = await saveImageToGitHub(github, fileName(entry.url), { bytes, contentType: entry.type || "image/webp" });
      await setThumbnail(notion, id, link);
      fs.rmSync(pictureOf(entry));
      delete list[id];
      writeList();
      console.log(`${label} ✓`);
      await new Promise((r) => setTimeout(r, 400));   // go easy on GitHub's limits
    } catch (err) {
      if (/GitHub 40[13]/.test(err.message)) stop(tokenProblem(err));   // every other picture would fail too
      failed++;
      console.error(`${label}: FAILED (${err.message.slice(0, 120)})`);
    }
  }

  // Remember the ones without a picture, so they aren't tried or counted again
  const saved = new Set(ready.map(([id]) => id));
  const skipped = before.filter((id) => stillMissing.has(id) && !saved.has(id));
  await saveSkipped(github, [...new Set([...skipped, ...without.map(([id]) => id)])]);
  if (without.length) {
    console.log(`\n${without.length} without a picture. Paste an image link in Notion's "thumbnail" for these:`);
    for (const [, e] of without) console.log(`  ${e.title}  ${e.url}  (${e.problem || "you deleted the picture"})`);
  }
  if (failed) return console.log(`\n${failed} not saved. Run  npm run screenshots:save  again to retry.`);
  fs.rmSync(LIST);
  fs.rmSync(path.join(FOLDER, "index.html"), { force: true });
  console.log("\nDone. The pictures show on the site in a few minutes.");
}

function tokenProblem(err) {
  if (/GitHub 403/.test(err.message)) {
    return "GitHub let the GITHUB_TOKEN in .env read the assets repo, but not write to it. Edit the token at\n"
      + "https://github.com/settings/personal-access-tokens : select the assets repo and set\n"
      + "Contents to \"Read and write\". Then run this again. Pictures not saved yet are kept.";
  }
  return /GitHub 401/.test(err.message)
    ? "GitHub refused the GITHUB_TOKEN in .env (expired or wrong). Make a new one at\n"
      + "https://github.com/settings/personal-access-tokens (only the assets repo, Contents: Read and write),\n"
      + "put it in .env, then try again. Your pictures are kept."
    : err.message;
}
function tokenWarning(err) {
  console.warn(`Note: ${tokenProblem(err)}\nYou can still take the pictures now; saving them needs the token.\n`);
  return [];
}

function stop(message) { console.error(message); process.exit(1); }
