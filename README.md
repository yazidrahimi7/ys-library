# Library

A design inspiration library: website cards sorted by category, managed in Notion.
Live at https://ylibrary.vercel.app

Built with **React + Vite**, with Tailwind and Motion available for new components
(e.g. ones copied from 21st.dev). The serverless functions in `api/` run on Vercel.

## Run it locally

```bash
npm install
npm run dev
```

Then open http://localhost:5173. The page reloads by itself when you save a file.

Locally, `/api/...` is passed on to the **live site** (see `vite.config.js`), so you
see the real cards. Forms sent from the local site (Submit, Upload, _archive) are real too.
If the live site can't be reached, it falls back to the saved copy in `public/data/cms.json`.

`npm run build` makes the finished site in `dist/` (Vercel does this on every deploy).

## Files

| File | What it does | Edit it to… |
|---|---|---|
| `src/config.js` | Site text, search placeholder, **categories and sidebar groups** | add/rename categories, change text |
| `src/styles.css` | All styling. Colors, font and sizes are at the top (`:root`) | change colors, fonts, spacing, cards per row |
| `src/App.jsx` | Pages: All, a category, search, _archive (`PREVIEW_COUNT`, `SKELETON_DELAY`) | change what a page shows |
| `src/components/` | Sidebar, search bar, cards, forms, PIN pad, image viewer, toast, swipe-to-delete | change one part of the page |
| `src/lib/` | Loading/sorting/searching cards, `_archive` requests | change card rules |
| `src/lib/haptics.js` | Small vibration on taps (Android), a tick on iPhone | strength (`PATTERNS`), which buttons (`TAPPABLE`) |
| `index.html` | The page shell: title, favicons, fonts | — |
| `public/` | Fonts, icons, images and `data/cms.json`, served as they are | swap images |
| `lib/notion.js` | Reads and adds rows in Notion (used by the files below) | change Notion column names (`PROPS` at the top) |
| `api/cards.js` | Live Notion cards on Vercel (`/api/cards`) | cache time (`CACHE_SECONDS`) |
| `api/submit.js` | Adds visitor submissions to Notion, unpublished (`/api/submit`) | length limits (`LIMITS`) |
| `api/thumb.js` | Screenshots websites for cards with no thumbnail (`/api/thumb`) | — |
| `lib/screenshot.js` | Captures a website screenshot (Microlink) | screenshot size (`VIEWPORT`) |
| `lib/github.js` | Saves files to the ys-library-assets repo | folder name (`FOLDER`) |
| `lib/thumbnails.js` | Screenshot → GitHub → Notion link, shared by the two APIs below | — |
| `lib/quota.js` | Tracks how many free screenshots are left | warning level (`LOW_AT`) |
| `lib/duplicates.js` | Decides when two links are the same website | ignored tracking bits, stand-in links |
| `api/check.js` | Live "already here?" check in the Submit form (`/api/check`) | — |
| `api/quota.js` | Screenshot quota for the Submit form's note (`/api/quota`) | — |
| `api/recapture.js` | Daily catch-up for cards still missing an image | time budget |
| `api/upload.js` | Your image uploads to the Screenshots gallery (`/api/upload`) | gallery tag (`GALLERY_TYPE`) |
| `api/card.js` | Right-click → Delete: tags the card "delete" and unpublishes it (`/api/card`) | — |
| `api/retake.js` | Right-click → Retake screenshot / Use social preview: new picture, link saved in Notion (`/api/retake`) | — |
| `lib/tried.js` | Remembers cards without any picture | how long to wait (`RETRY_DAYS`) |
| `lib/preview.js` | Finds a website's social preview image (the one WhatsApp shows) | size limits |
| `api/archive.js` | The private `_archive` folder, behind a 6-digit PIN (`/api/archive`) | length limits (`LIMITS`) |
| `scripts/sync-notion.mjs` | Saves Notion cards to `public/data/cms.json` (`npm run sync`) | — |
| `public/data/cms.json` | Saved copy of the Notion cards, used as a backup | don't edit by hand |

## Adding uiarc.dev components

The project is set up for the shadcn command with the **@uiarc** registry
(`components.json`), so a free [uiarc.dev](https://uiarc.dev/components) component installs with:

```bash
npx shadcn@latest add @uiarc/button
```

Files land in `src/components/arc/` and are used like any component:
`import { Button } from "@/components/arc/button/button";` (`@/` means `src/`).

- uiarc's shared tokens are in `src/components/arc/foundation.css`, loaded in `src/main.jsx`
  before `src/styles.css`. The page is `data-theme="dark"`, and the site's own colours in
  `src/styles.css` win where names overlap (`--surface`, `--border`, `--danger`…).
- Free items are MIT (see `src/components/arc/LICENSE.txt`); Pro items need a uiarc Pro account.
- Don't run `shadcn init`: it would rewrite `src/styles.css`. `components.json` is already there.

## Pages

- **All** (`#all`): a **Featured** row (cards tagged `Featured` in Notion), then up to
  8 cards from each category that has any, with a **View all** link when there are more.
  Gallery categories (Screenshots) aren't shown here — only on their own page.
- **A category** (e.g. `#web`): every card in that category.
- **Search**: type in the search bar to search titles, descriptions, links and
  categories across all cards. `Esc` clears it.

Icons are from [Lucide](https://lucide.dev/icons) (`lucide-react`): add the icon to the
list in `src/components/Icon.jsx`, then use `<Icon name="name" />`.

## Cards from Notion (headless CMS)

Cards are managed in the **library CMS** Notion database.

- **On Vercel:** the site reads Notion live through `api/cards.js`. Edits in
  Notion appear within about a minute — nothing to run.
- **Locally:** the site reads `data/cms.json`, a saved copy created by
  `npm run sync`. It's also the backup if the live API ever fails.

| Notion column | Used for |
|---|---|
| `title` | Card title. Put **⭐** in it to pin the card to the top |
| `url` | Where the card links (opens in a new tab). `https://` is added if missing |
| `thumbnail` | Image link for the card. Leave empty to get an automatic screenshot |
| `description` | Card description |
| `type` | Categories the card appears in (tag names must match the sidebar names in `src/config.js`; cards tagged `Learn` show under **UX** too). Add the **Featured** tag to also show it in the Featured row, or the **More** tag to list it at the bottom of the All page. A row with no `url` (e.g. a Figma plugin) needs a `title` and `description`, and is listed under **More** on its category's page (not on All) |
| `Published` | Only checked rows appear on the site |
| `tags` | Optional. Free-form tags for gallery images, filled by the Upload form |
| `order` | Optional Number column. Position: 1 first, 2 second… Empty = after numbered cards |

Card order in each category: ⭐ cards first → then `order` → then newest.

## Automatic screenshots

When a card's `thumbnail` is empty, the first visit to the live site:

1. captures a screenshot of the website (via [Microlink](https://microlink.io), free plan: 25 per day),
2. saves it in the public **ys-library-assets** GitHub repo, in `thumbnails/`,
3. writes its permanent link (served by [jsDelivr](https://www.jsdelivr.com)) into the
   row's `thumbnail` column in Notion.

After that the card just uses that link, so each website is captured only once.

- Popups (cookie banners, newsletter modals, chat bubbles) are removed before the
  picture is taken. If one still shows, add its CSS selector to `HIDE_SELECTORS` in
  `lib/screenshot.js`, then clear that card's `thumbnail` to capture it again.
- **Daily limit:** the free plan allows 25 screenshots per 24 hours. The remaining count
  is saved in `status/screenshots.json` in the assets repo. When 5 or fewer are left,
  the Submit form shows a small note. When none are left, screenshots pause (cards show
  a grey box) and resume automatically after the reset — on the next visit, or the daily
  catch-up run (`api/recapture.js`, 06:00 UTC, set in `vercel.json`).
- Some sites block screenshot tools completely (e.g. "Access Denied") — paste your own
  image link in `thumbnail` for those.
- Want a different image? Replace the link in `thumbnail`.
- **Added many websites at once?** Run `npm run screenshots` on your computer: it uses your own
  Chrome, with no daily limit. Look through the pictures, delete any you don't like, then run
  `npm run screenshots:save`. A toast reminds you when more than 10 are waiting (only in
  browsers where your upload password is saved).
- Want a fresh screenshot? Right-click the card (long press on phones) → **Retake screenshot**.
  It uses one or two of the daily free ones, and keeps the old picture if the new one fails.
- **Website blocks screenshots?** Its social preview image is used instead, by itself, if it
  has one. If nothing works, the card is left alone for 30 days (`status/no-picture.json`).
  You can also pick it yourself: right-click → **Use social preview**.
- Old screenshots in Notion's `screenshot` column are moved to GitHub automatically;
  after that the column isn't used and can be deleted.
- Only works on the live site (locally, cards without a thumbnail show a grey box).

**Setup:** create a fine-grained GitHub token at https://github.com/settings/personal-access-tokens
with access to **only** `ys-library-assets` and **Contents: Read and write**. In Vercel, add:
- `GITHUB_TOKEN` = that token
- `GITHUB_ASSETS_REPO` = `yazidrahimi7/ys-library-assets`
- `CRON_SECRET` = any long random text (protects the daily catch-up run)
- `UPLOAD_PASSWORD` = your upload password (for uploading to the Screenshots gallery)
- `ARCHIVE_PIN` = your 6-digit PIN for the private `_archive` folder
- `ARCHIVE_KEY` = not needed; only if you switch on scrambled notes (see `_archive` below)

## Screenshots gallery

The **Screenshots** category (`layout: "gallery"` in `src/config.js`) shows images in a
masonry layout — 4 columns on desktop, 3 on tablet, 2 on phones (`--gallery-columns` in
`src/styles.css`). Click an image to view it enlarged; use the arrows or ←/→ keys to browse.

**Uploading (only you):** on the Screenshots page the Submit button becomes **Upload**.
Choose an image, add tags separated by commas (e.g. `onboarding, fintech, dark mode`), and enter your password (asked once;
the browser remembers it). The image is shrunk to a JPEG (max 1200px wide) in the browser,
saved in the assets repo under `screenshots/`, and added to Notion as a published row
tagged `Screenshots`, with your tags in the `tags` column. It appears in the gallery right away.
Tags show under the image when it's enlarged, and the search bar searches them too.

Setup: in Vercel add `UPLOAD_PASSWORD` = your password. Never put the password in the code — this repo is public. Without it, nobody
(including you) can upload — the assets repo is public, so uploads must be locked.

On a computer, press **S** anywhere to open the submit form (Ctrl/⌘ K jumps to the search).

In the image viewer, pinch to zoom (Ctrl + scroll on a computer), drag to look around, and
double-tap to go back to normal (`src/lib/useZoom.js`). Le Mage uses the same viewer.

You can also add gallery images straight in Notion: a row with `type` = Screenshots,
`Published` ticked, and the image link in `thumbnail` (no `url` needed).

## Private folder: _archive

`_archive` (under **Others** in the sidebar) is a locked folder:

- **Opening it:** one click only selects it; **double-click** (or double-tap) opens it, like
  a folder on your computer. Then enter the **6-digit PIN** on the keypad (or type it).
  It stays open until the page is reloaded.
- **Inside:** a simple list — site icon, title and domain, ↗. Rows without a link show just the title.
- **Tabs:** the chips at the top are **Social media** (opens first), **Le Mage** and **Le Dot**.
  Le Mage is a gallery of images, saved exactly as they are (up to 4.4 MB). They're kept in Notion
  as the row's page cover, not in the public assets repo. A small copy (the row's page icon) is
  shown in the grid so it opens fast; opening an image loads the original.
  Images are blurred until you double-click (or double-tap) them; after that one click opens them,
  and another double-click blurs them again.
  They all blur when you leave the tab or the folder. Right-click or hold one to delete it.
  Le Dot rows are a name and a description, and it has its own search box. Change the tabs in
  `tabs` in `src/config.js` and `ARCHIVE_TABS` in `lib/notion.js`.
- **Adding:** the **Add** button adds to the open tab. Its form has just **Title** and **URL**,
  both optional (but not both empty); in Le Mage it has **Image** and **Title**, in Le Dot **Name**, **Description** and **Video** (optional). Rows are added
  to Notion published, tagged `_archive` (plus `Le Mage` or `Le Dot`).
  If the title is empty, the domain is shown instead.
- **Private:** rows tagged `_archive` are never sent by `/api/cards`, never saved in
  `data/cms.json`, never screenshotted, and don't show in search. Only `/api/archive` sends
  them, and only with the right PIN. A wrong PIN waits 1.5 seconds before answering, to slow
  down guessing.
- **Deleting:** on phones and tablets, swipe a row to the left. A short swipe shows a red
  **Delete** button; swiping past half the row deletes it straight away. On desktop, press and
  hold a row to show Delete. Deleting unticks `Published` in Notion (the row isn't erased —
  tick it again to bring it back), and a toast confirms it.
- **Scrambling notes in Notion (off):** the site can encrypt Le Dot's names and descriptions, so Notion
  only shows `enc1:…`. To switch it on, add `"Le Dot"` to `SECRET_TABS` in `lib/notion.js` and
  `ARCHIVE_KEY` (a long random text, 32+ characters) in Vercel. **Without that key scrambled notes
  can't be read again**, so keep a copy in a safe place and never change it.
- **Videos in Le Dot:** a note can have one video (MP4, MOV or WebM, up to 100 MB). It goes from the
  browser straight to a **private** Vercel Blob store; the links to watch it stop working after
  6 hours. If a device can't play it straight from the store, it's loaded through `api/video.js`.
  Most phones can't play AV1 videos: those play in our own player (`src/components/Av1Video.jsx`),
  which decodes them on the device with dav1d (`public/av1/`, from ogv.js 1.9.0). Nothing is converted or copied. In Notion the note ends with a `[video:…]` line (leave it there): only
  a reference, it can't be opened. Anyone with access to the Vercel account can open the video. Deleting the note erases its video for good.
  Uploads stop at 900 MB in total, because going over the free 1 GB locks the store for 30 days.
  Setup: in Vercel open the project → **Storage** → **Create Storage** → **Blob** → access **Private**,
  connect it to this project, then redeploy. Code and limits: `lib/videos.js`.
- You can also add rows straight in Notion: `type` = `_archive`, `Published` ticked. For the other
  tabs, add the tag `Le Mage` or `Le Dot` too.

Setup: in Vercel add `ARCHIVE_PIN` = your 6-digit PIN (numbers only), then redeploy. Never put
the PIN in the code — this repo is public.

## Loading

If cards take more than ¼ second to load, grey shimmering placeholders show in their
place (`SKELETON_DELAY` in `src/App.jsx`). Each image also shimmers until it has loaded.

## Visitor submissions

While you type the link, the form checks Notion (published and unpublished rows) and blocks
a website that's already there. To list duplicates already in Notion, run `npm run duplicates`;
`npm run duplicates -- --remove` moves extra **unpublished** copies to Notion's trash.

The **Submit** buttons open a form. Each submission becomes a new row in Notion with
`Published` **unchecked**. To approve one, tick `Published` — it appears on the site
within a minute. To reject it, delete the row.

An image uploaded with a submission is the row's page cover in Notion. It stays private there
until you tick `Published`; then it's copied to the public assets repo the first time the card is shown.

Built-in protection against junk:
- Links must start with `http://` or `https://`, and fields have length limits.
- The category must be one of the existing `type` tags (visitors can't create new tags).
- Visitors can't add ⭐ to pin their own submission, or pick the Featured tag.
- A hidden "spam trap" field catches simple bots.

## Setup

**Notion integration (once)**
1. Create an integration at https://www.notion.so/profile/integrations and copy its secret.
2. On its **Capabilities** tab, turn on **Read content**, **Update content** and **Insert content**.
3. In Notion, open the library CMS database → `•••` → **Connections** → add the integration.
4. Copy `.env.example` to `.env` and paste the secret after `NOTION_TOKEN=`.

**Locally, after editing Notion**, refresh the saved copy with:

```bash
npm run sync
```

`.env` holds your secret, so never upload it or put it in the website files.

## Deploy to Vercel

Vercel builds the site (`npm run build` → `dist/`, set in `vercel.json`) and runs
`api/` as functions. Every push to the `main` branch on GitHub redeploys the site;
pushing another branch gives it its own preview link.

1. Put this folder on GitHub (`.env` is excluded by `.gitignore`).
2. On https://vercel.com → **Add New… → Project** → import the repo.
   Build settings come from `vercel.json`, so leave them as they are.
3. Before clicking Deploy, open **Environment Variables** and add:
   - `NOTION_TOKEN` = your integration secret
   - `NOTION_DATABASE_ID` = `4b24498e05e045868c51a9458593651d`
4. Deploy. Check `https://<your-site>.vercel.app/api/cards` shows your cards as JSON.

Changed the secret later? Update it in Vercel → Settings → Environment Variables, then **Redeploy**.

## Ideas for later

- Rate limiting for submissions if spam becomes a problem.
